import { Injectable } from '@nestjs/common';

import type { ReceiveResult, ReceiveTriggerInput } from '../../domain/model.js';
import { gateTrigger } from '../../domain/policies/gate.js';
import { AgentDispatchStore } from '../../domain/store.js';
import { DispatchAssessor } from '../ports/assessor.js';
import {
  DispatchTelemetry,
  NoopDispatchTelemetry,
} from '../ports/dispatch-telemetry.js';
import { DispatchPolicyReader } from '../ports/policy-reader.js';

export type HandbackResult =
  'requeued' | 'not_found' | 'not_subscribed' | 'not_routed';

/**
 * Application service: wake-dispatch command surface.
 *
 * `receive` persists Triggers; if the Thread already has an open followup
 * Subscription, the Trigger is marked `routed` and skips Eval.
 * `evaluateDue` batches queued Triggers, runs Gate + Assessor; accept creates
 * Ticket + followup Subscription. `handback` returns a routed Trigger to Eval.
 */
@Injectable()
export class AgentDispatchEngine {
  constructor(
    private readonly store: AgentDispatchStore,
    private readonly policies: DispatchPolicyReader,
    private readonly assessor: DispatchAssessor,
    private readonly telemetry: DispatchTelemetry = new NoopDispatchTelemetry(),
  ) {}

  async receive(input: ReceiveTriggerInput): Promise<ReceiveResult> {
    const existing = await this.store.findTriggerBySourceEvent(
      input.userId,
      input.source,
      input.sourceEventId,
    );
    if (existing != null) {
      return 'duplicate';
    }

    const thread = await this.store.upsertThread({
      userId: input.userId,
      key: input.threadKey,
      source: input.source,
      meta: input.threadMeta ?? null,
    });

    const subscribers = await this.store.listOpenFollowupTicketIds(thread.id);
    const disposition = subscribers.length > 0 ? 'routed' : 'queued';

    await this.store.insertTrigger({
      userId: input.userId,
      threadId: thread.id,
      source: input.source,
      sourceEventId: input.sourceEventId,
      payload: input.payload,
      disposition,
      receivedAt: input.receivedAt ?? new Date(),
    });
    this.telemetry.triggerDisposition(disposition);
    if (disposition === 'routed') {
      this.telemetry.routed();
      return 'routed';
    }
    return 'stored';
  }

  /**
   * Advance due Eval work. Empty queue → zero model calls.
   * Routed Triggers are not evaluated here — they already belong to Tickets.
   */
  async evaluateDue(): Promise<void> {
    const threadIds = await this.store.listThreadIdsWithQueuedTriggers();
    for (const threadId of threadIds) {
      await this.evaluateThread(threadId);
    }
  }

  /**
   * Ticket hands a routed Trigger back for a fresh Eval (wrong claim).
   * Keeps the Subscription; only the Trigger returns to `queued`.
   */
  async handback(
    ticketId: string,
    triggerId: string,
    reason: string,
  ): Promise<HandbackResult> {
    const ticket = await this.store.findOpenTicket(ticketId);
    if (ticket == null) {
      return 'not_found';
    }
    const trigger = await this.store.findTriggerById(triggerId);
    if (trigger == null) {
      return 'not_found';
    }
    if (trigger.disposition !== 'routed') {
      return 'not_routed';
    }
    const subscribed = await this.store.hasFollowupSubscription(
      ticketId,
      trigger.threadId,
    );
    if (!subscribed) {
      return 'not_subscribed';
    }

    await this.store.markTriggersDisposition(
      [triggerId],
      'queued',
      `handback:${reason}`,
    );
    return 'requeued';
  }

  private async evaluateThread(threadId: string): Promise<void> {
    const queued = await this.store.listQueuedTriggers(threadId);
    const primary = queued[0];
    if (primary == null) {
      return;
    }
    const policy = await this.policies.forUser(primary.userId);
    const localHour = readLocalHour(primary.payload);
    // cooldownMs <= 0 disables the window (same-ms accepts must not self-block).
    const threadAcceptedRecently =
      policy.cooldownMs > 0 &&
      (await this.store.threadAcceptedSince(
        threadId,
        new Date(Date.now() - policy.cooldownMs),
      ));

    const admission = gateTrigger({
      policy,
      payload: primary.payload,
      localHour,
      threadAcceptedRecently,
    });

    const triggerIds = queued.map((t) => t.id);

    if (!admission.admit) {
      await this.store.markTriggersDisposition(
        triggerIds,
        'filtered',
        admission.reason,
      );
      this.telemetry.triggerDisposition('filtered');
      return;
    }

    await this.store.markTriggersDisposition(triggerIds, 'in_eval');
    const evaluation = await this.store.createEval({
      userId: primary.userId,
      threadId,
      triggerIds,
      primaryTriggerId: primary.id,
    });

    const outcome = await this.assessor.assess({
      admission,
      payloads: queued.map((t) => t.payload),
    });

    await this.store.decideEval({
      evalId: evaluation.id,
      decision: outcome.decision,
      decisionReason: { code: outcome.reason },
    });
    await this.store.markTriggersDisposition(triggerIds, 'decided');
    this.telemetry.triggerDisposition('decided');
    this.telemetry.evalDecision(outcome.decision);

    if (outcome.decision === 'accept') {
      const ticket = await this.store.createTicket({
        userId: primary.userId,
        evalId: evaluation.id,
        originTriggerId: primary.id,
        mandateVia: admission.via,
        mandateMeta: {
          basis: admission.basis,
          assessor: outcome.reason,
        },
      });
      await this.store.subscribe({
        ticketId: ticket.id,
        threadId,
        kind: 'followup',
      });
      this.telemetry.ticketCreated(primary.userId, ticket.id);
    }
  }
}

function readLocalHour(
  payload: Readonly<Record<string, unknown>>,
): number | null {
  const raw = payload['localHour'];
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < 0 ||
    raw > 23
  ) {
    return null;
  }
  return raw;
}
