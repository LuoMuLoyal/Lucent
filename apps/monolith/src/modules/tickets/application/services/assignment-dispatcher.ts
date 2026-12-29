import { Injectable } from '@nestjs/common';

import type { AgentTriggerRecord } from '../../domain/model.js';
import { gateFollowup } from '../../domain/policies/gate.js';
import { AgentDispatchStore } from '../../domain/store.js';
import {
  DispatchTelemetry,
  NoopDispatchTelemetry,
} from '../ports/dispatch-telemetry.js';
import { DispatchPolicyReader } from '../ports/policy-reader.js';
import { TicketOutbox } from '../ports/ticket-outbox.js';
import { WorkerRuntime } from '../ports/worker-runtime.js';

const MAX_HOUR_OF_DAY = 23;

/** After this many ended failed Assignments, Ticket is blocked (no model Watchdog). */
export const ASSIGNMENT_MAX_FAILURES = 3;

/**
 * Assignment delivery control flow: pending Assignments and routed Triggers → Worker → Outbox.
 *
 * No model calls here; {@link WorkerRuntime} owns execution.
 * Routed Triggers skip Eval but still pass {@link gateFollowup} (proactive + quiet hours).
 */
@Injectable()
export class AssignmentDispatcher {
  constructor(
    private readonly store: AgentDispatchStore,
    private readonly worker: WorkerRuntime,
    private readonly outbox: TicketOutbox,
    private readonly policies: DispatchPolicyReader,
    private readonly telemetry: DispatchTelemetry = new NoopDispatchTelemetry(),
  ) {}

  async deliverDue(): Promise<void> {
    await this.deliverPendingAssignments();
    await this.deliverRoutedTriggers();
  }

  private async deliverPendingAssignments(): Promise<void> {
    const pending = await this.store.listPendingAssignments();
    for (const assignment of pending) {
      const ticket = await this.store.findOpenTicket(assignment.ticketId);
      if (ticket == null) {
        continue;
      }
      const origin = await this.store.findTriggerById(ticket.originTriggerId);
      const triggers = origin == null ? [] : [origin];
      await this.runTurn(ticket.userId, ticket.id, assignment.id, triggers);
    }
  }

  private async deliverRoutedTriggers(): Promise<void> {
    const threadIds = await this.store.listThreadIdsWithRoutedTriggers();
    for (const threadId of threadIds) {
      const routed = await this.store.listRoutedTriggers(threadId);
      if (routed.length === 0) {
        continue;
      }
      const ticketIds = await this.store.listOpenFollowupTicketIds(threadId);
      if (ticketIds.length === 0) {
        // Subscription ended between receive and deliver — re-enter Gate.
        await this.store.markTriggersDisposition(
          routed.map((t) => t.id),
          'queued',
          'subscription_ended',
        );
        continue;
      }

      const primary = routed[0];
      if (primary == null) {
        continue;
      }
      const policy = await this.policies.forUser(primary.userId);
      const localHour = readLocalHour(primary.payload);
      const admission = gateFollowup({ policy, localHour });
      if (!admission.admit) {
        await this.store.markTriggersDisposition(
          routed.map((t) => t.id),
          'filtered',
          admission.reason,
        );
        this.telemetry.triggerDisposition('filtered');
        continue;
      }

      for (const ticketId of ticketIds) {
        const ticket = await this.store.findOpenTicket(ticketId);
        if (ticket == null) {
          continue;
        }
        let assignment = await this.store.findActiveAssignment(ticketId);
        if (assignment == null) {
          assignment = await this.store.createAssignment(ticketId);
        }
        await this.runTurn(ticket.userId, ticketId, assignment.id, routed);
      }
      await this.store.markTriggersDisposition(
        routed.map((t) => t.id),
        'delivered',
        'delivered_to_assignment',
      );
      this.telemetry.triggerDisposition('delivered');
    }
  }

  private async runTurn(
    userId: string,
    ticketId: string,
    assignmentId: string,
    triggers: readonly AgentTriggerRecord[],
  ): Promise<void> {
    const workerSessionId = `worker:${ticketId}`;
    await this.store.bindWorkerSession(ticketId, workerSessionId);
    const started = await this.store.startAssignment(assignmentId);
    const report = await this.worker.run({
      userId,
      ticketId,
      assignmentId: started.id,
      workerSessionId,
      triggers,
    });
    await this.store.reportAssignment({
      assignmentId: started.id,
      kind: report.kind,
      report: report.body,
      end: report.end === true,
    });
    this.telemetry.assignmentReport(report.kind);
    if (report.end === true) {
      this.telemetry.assignmentEnded(userId, ticketId, started.id, report.kind);
    }
    await this.outbox.publish({
      userId,
      ticketId,
      assignmentId: started.id,
      kind: report.kind,
      body: report.body,
    });

    if (
      report.end === true &&
      (report.kind === 'ready' || report.kind === 'dropped')
    ) {
      await this.store.closeTicket(
        ticketId,
        report.kind === 'dropped' ? 'dropped' : 'closed',
        typeof report.body['summary'] === 'string'
          ? report.body['summary']
          : null,
      );
    }

    if (report.kind === 'failed' && report.end === true) {
      const failures = await this.store.countFailedAssignments(ticketId);
      if (failures >= ASSIGNMENT_MAX_FAILURES) {
        await this.store.blockTicket(ticketId, 'repeated_assignment_failure');
        this.telemetry.ticketBlocked(
          userId,
          ticketId,
          'repeated_assignment_failure',
        );
        await this.outbox.publish({
          userId,
          ticketId,
          assignmentId: started.id,
          kind: 'blocked',
          body: { reason: 'repeated_assignment_failure', failures },
        });
      }
    }
  }
}

function readLocalHour(
  payload: Readonly<Record<string, unknown>>,
): number | null {
  const raw = payload['localHour'];
  if (
    typeof raw !== 'number' ||
    !Number.isFinite(raw) ||
    raw < 0 ||
    raw > MAX_HOUR_OF_DAY
  ) {
    return null;
  }
  return Math.floor(raw);
}
