import { Injectable } from '@nestjs/common';

import type { ReceiveResult, ReceiveTriggerInput } from '../../domain/model.js';
import { gateTrigger } from '../../domain/policies/gate.js';
import { AgentDispatchStore } from '../../domain/store.js';
import { DispatchAssessor } from '../ports/assessor.js';
import { DispatchPolicyReader } from '../ports/policy-reader.js';

/**
 * Application service: wake-dispatch command surface.
 *
 * `receive` persists Triggers. `evaluateDue` batches queued Triggers per
 * Thread, runs the domain Gate, then the Assessor port (rules in Phase B).
 * Accept creates a Ticket + Mandate.
 */
@Injectable()
export class AgentDispatchEngine {
  constructor(
    private readonly store: AgentDispatchStore,
    private readonly policies: DispatchPolicyReader,
    private readonly assessor: DispatchAssessor,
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

    await this.store.insertTrigger({
      userId: input.userId,
      threadId: thread.id,
      source: input.source,
      sourceEventId: input.sourceEventId,
      payload: input.payload,
      disposition: 'queued',
      receivedAt: input.receivedAt ?? new Date(),
    });

    return 'stored';
  }

  /**
   * Advance due work. Empty queue → zero model calls.
   * Phase B Assessor is rule-based (still zero LLM).
   */
  async evaluateDue(): Promise<void> {
    const threadIds = await this.store.listThreadIdsWithQueuedTriggers();
    for (const threadId of threadIds) {
      await this.evaluateThread(threadId);
    }
  }

  private async evaluateThread(threadId: string): Promise<void> {
    const queued = await this.store.listQueuedTriggers(threadId);
    const primary = queued[0];
    if (primary == null) {
      return;
    }
    const policy = await this.policies.forUser(primary.userId);
    const localHour = readLocalHour(primary.payload);
    const threadAcceptedRecently = await this.store.threadAcceptedSince(
      threadId,
      new Date(Date.now() - policy.cooldownMs),
    );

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

    if (outcome.decision === 'accept') {
      await this.store.createTicket({
        userId: primary.userId,
        evalId: evaluation.id,
        originTriggerId: primary.id,
        mandateVia: admission.via,
        mandateMeta: {
          basis: admission.basis,
          assessor: outcome.reason,
        },
      });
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
