import { Injectable } from '@nestjs/common';

import { AgentDispatchStore } from '../../domain/store.js';
import { DispatchTelemetry } from '../ports/dispatch-telemetry.js';
import { TicketOutbox } from '../ports/ticket-outbox.js';

/** Running Assignments older than this are treated as stuck (no LLM Watchdog). */
export const ASSIGNMENT_STALE_MS = 30 * 60 * 1000;

/**
 * Deterministic Assignment health.
 *
 * Stale running work → end Assignment as blocked, mark Ticket blocked,
 * notify via Outbox + audit. No model involved.
 */
@Injectable()
export class AssignmentHealth {
  constructor(
    private readonly store: AgentDispatchStore,
    private readonly outbox: TicketOutbox,
    private readonly telemetry: DispatchTelemetry,
  ) {}

  async checkStale(now: Date = new Date()): Promise<number> {
    const before = new Date(now.getTime() - ASSIGNMENT_STALE_MS);
    const stale = await this.store.listRunningAssignmentsStartedBefore(before);
    let blocked = 0;
    for (const assignment of stale) {
      const ticket = await this.store.findOpenTicket(assignment.ticketId);
      if (ticket == null) {
        await this.store.reportAssignment({
          assignmentId: assignment.id,
          kind: 'blocked',
          report: { reason: 'stale_running' },
          end: true,
        });
        continue;
      }
      await this.store.reportAssignment({
        assignmentId: assignment.id,
        kind: 'blocked',
        report: { reason: 'stale_running' },
        end: true,
      });
      await this.store.blockTicket(ticket.id, 'assignment_stale');
      this.telemetry.assignmentReport('blocked');
      this.telemetry.ticketBlocked(
        ticket.userId,
        ticket.id,
        'assignment_stale',
      );
      this.telemetry.assignmentEnded(
        ticket.userId,
        ticket.id,
        assignment.id,
        'blocked',
      );
      await this.outbox.publish({
        userId: ticket.userId,
        ticketId: ticket.id,
        assignmentId: assignment.id,
        kind: 'blocked',
        body: { reason: 'assignment_stale' },
      });
      blocked += 1;
    }
    return blocked;
  }
}
