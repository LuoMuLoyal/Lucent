import { Injectable } from '@nestjs/common';

import type { AgentTriggerRecord, ReportKind } from '../../domain/model.js';

export interface WorkerTurnInput {
  readonly userId: string;
  readonly ticketId: string;
  readonly assignmentId: string;
  readonly workerSessionId: string;
  readonly triggers: readonly AgentTriggerRecord[];
}

export interface WorkerTurnReport {
  readonly kind: ReportKind;
  readonly body: Readonly<Record<string, unknown>>;
  /** When true, Assignment moves to ended after recording the report. */
  readonly end?: boolean;
}

/**
 * Outbound port: run one Worker turn for an Assignment.
 *
 * Default ships a stub (zero LLM). Later: graph / deepagents adapter.
 * Workers must not speak to users — only return a report for Outbox.
 */
@Injectable()
export abstract class WorkerRuntime {
  abstract run(input: WorkerTurnInput): Promise<WorkerTurnReport>;
}
