import { Injectable } from '@nestjs/common';

import { MetricsService } from '../../../../common/metrics/metrics.service.js';
import { AuditLogService } from '../../../audit-log/index.js';
import type {
  EvalDecision,
  ReportKind,
  TriggerDisposition,
} from '../../domain/model.js';
import { DispatchTelemetry } from '../ports/dispatch-telemetry.js';

/** Prometheus counters + audit_logs for ticket create / block / assignment end. */
@Injectable()
export class ObservabilityDispatchTelemetry extends DispatchTelemetry {
  constructor(
    private readonly metrics: MetricsService,
    private readonly audit: AuditLogService,
  ) {
    super();
  }

  triggerDisposition(disposition: TriggerDisposition): void {
    this.metrics.recordTicketTrigger(disposition);
  }

  evalDecision(decision: EvalDecision): void {
    this.metrics.recordTicketEval(decision);
  }

  routed(): void {
    this.metrics.recordTicketRouted();
  }

  assignmentReport(kind: ReportKind): void {
    this.metrics.recordTicketAssignment(kind);
  }

  ticketCreated(userId: string, ticketId: string): void {
    this.audit.logFireAndForget({
      userId,
      action: 'ticket.created',
      resourceType: 'agent_ticket',
      resourceId: ticketId,
    });
  }

  ticketBlocked(userId: string, ticketId: string, reason: string): void {
    this.audit.logFireAndForget({
      userId,
      action: 'ticket.blocked',
      resourceType: 'agent_ticket',
      resourceId: ticketId,
      metadata: { reason },
    });
  }

  assignmentEnded(
    userId: string,
    ticketId: string,
    assignmentId: string,
    kind: ReportKind,
  ): void {
    this.audit.logFireAndForget({
      userId,
      action: 'ticket.assignment.ended',
      resourceType: 'agent_assignment',
      resourceId: assignmentId,
      metadata: { ticketId, kind },
    });
  }
}
