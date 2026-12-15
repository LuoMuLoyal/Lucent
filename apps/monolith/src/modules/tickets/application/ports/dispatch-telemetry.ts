import { Injectable } from '@nestjs/common';

import type {
  EvalDecision,
  ReportKind,
  TriggerDisposition,
} from '../../domain/model.js';

/**
 * Governance / observability sink for wake dispatch.
 *
 * Metrics stay low-cardinality; audit carries ticket ids. Implementations
 * must not block the Pass loop on IO failures.
 */
@Injectable()
export abstract class DispatchTelemetry {
  abstract triggerDisposition(disposition: TriggerDisposition): void;
  abstract evalDecision(decision: EvalDecision): void;
  abstract routed(): void;
  abstract assignmentReport(kind: ReportKind): void;
  abstract ticketCreated(userId: string, ticketId: string): void;
  abstract ticketBlocked(
    userId: string,
    ticketId: string,
    reason: string,
  ): void;
  abstract assignmentEnded(
    userId: string,
    ticketId: string,
    assignmentId: string,
    kind: ReportKind,
  ): void;
}

/** Test / silent default. */
@Injectable()
export class NoopDispatchTelemetry extends DispatchTelemetry {
  triggerDisposition(): void {
    /* no-op */
  }
  evalDecision(): void {
    /* no-op */
  }
  routed(): void {
    /* no-op */
  }
  assignmentReport(): void {
    /* no-op */
  }
  ticketCreated(): void {
    /* no-op */
  }
  ticketBlocked(): void {
    /* no-op */
  }
  assignmentEnded(): void {
    /* no-op */
  }
}
