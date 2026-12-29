import { Injectable } from '@nestjs/common';

import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService, toJsonValue } from '../../../../prisma/index.js';
import type {
  AgentAssignment,
  AgentEval,
  AgentThread,
  AgentTicket,
  AgentTrigger,
} from '../../../../common/contracts/prisma.js';
import {
  ASSIGNMENT_STATUSES,
  EVAL_DECISIONS,
  EVAL_STATUSES,
  MANDATE_VIAS,
  REPORT_KINDS,
  SUBSCRIPTION_KINDS,
  TICKET_STAGES,
  TRIGGER_DISPOSITIONS,
  type AgentAssignmentRecord,
  type AgentEvalRecord,
  type AgentSubscriptionRecord,
  type AgentTicketRecord,
  type AgentThreadRecord,
  type AgentTriggerRecord,
  type EvalDecision,
  type MandateVia,
  type ReportKind,
  type SubscriptionKind,
  type TriggerDisposition,
} from '../../domain/model.js';
import { AgentDispatchStore } from '../../domain/store.js';

const TRIGGER_DISPOSITION_SET = new Set<string>(TRIGGER_DISPOSITIONS);
const EVAL_STATUS_SET = new Set<string>(EVAL_STATUSES);
const EVAL_DECISION_SET = new Set<string>(EVAL_DECISIONS);
const MANDATE_VIA_SET = new Set<string>(MANDATE_VIAS);
const TICKET_STAGE_SET = new Set<string>(TICKET_STAGES);
const ASSIGNMENT_STATUS_SET = new Set<string>(ASSIGNMENT_STATUSES);
const REPORT_KIND_SET = new Set<string>(REPORT_KINDS);
const SUBSCRIPTION_KIND_SET = new Set<string>(SUBSCRIPTION_KINDS);

function isTriggerDisposition(value: string): value is TriggerDisposition {
  return TRIGGER_DISPOSITION_SET.has(value);
}

function isEvalStatus(value: string): value is AgentEvalRecord['status'] {
  return EVAL_STATUS_SET.has(value);
}

function isEvalDecision(value: string): value is EvalDecision {
  return EVAL_DECISION_SET.has(value);
}

function isMandateVia(value: string): value is MandateVia {
  return MANDATE_VIA_SET.has(value);
}

function isTicketStage(value: string): value is AgentTicketRecord['stage'] {
  return TICKET_STAGE_SET.has(value);
}

function isAssignmentStatus(
  value: string,
): value is AgentAssignmentRecord['status'] {
  return ASSIGNMENT_STATUS_SET.has(value);
}

function isReportKind(value: string): value is ReportKind {
  return REPORT_KIND_SET.has(value);
}

function isSubscriptionKind(value: string): value is SubscriptionKind {
  return SUBSCRIPTION_KIND_SET.has(value);
}

function narrowRequired<T extends string>(
  value: string,
  guard: (input: string) => input is T,
  field: string,
): T {
  if (!guard(value)) {
    throw new DomainFailureException(
      createDomainFailure({
        kind: 'internal',
        code: 'INTERNAL_ERROR',
        detail: `Unknown ${field}: ${value}`,
      }),
    );
  }
  return value;
}

function narrowOptional<T extends string>(
  value: string | null,
  guard: (input: string) => input is T,
  field: string,
): T | null {
  if (value == null) return null;
  return narrowRequired(value, guard, field);
}

@Injectable()
export class PrismaAgentDispatchStore extends AgentDispatchStore {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findTriggerBySourceEvent(
    userId: string,
    source: string,
    sourceEventId: string,
  ): Promise<AgentTriggerRecord | null> {
    const row = await this.prisma.orm.AgentTrigger.where({
      userId,
      source,
      sourceEventId,
    }).first();
    return row == null ? null : mapTrigger(row);
  }

  async findTriggerById(triggerId: string): Promise<AgentTriggerRecord | null> {
    const row = await this.prisma.orm.AgentTrigger.where({
      id: triggerId,
    }).first();
    return row == null ? null : mapTrigger(row);
  }

  async findOpenTicket(ticketId: string): Promise<AgentTicketRecord | null> {
    const row = await this.prisma.orm.AgentTicket.where({
      id: ticketId,
      stage: 'open',
    }).first();
    return row == null ? null : mapTicket(row);
  }

  async upsertThread(input: {
    readonly userId: string;
    readonly key: string;
    readonly source: string;
    readonly meta: Readonly<Record<string, unknown>> | null;
  }): Promise<AgentThreadRecord> {
    const metaJson = input.meta == null ? null : toJsonValue(input.meta);
    const row = await this.prisma.orm.AgentThread.upsert({
      conflictOn: ['userId', 'key'],
      create: {
        userId: input.userId,
        key: input.key,
        source: input.source,
        ...(metaJson == null ? {} : { meta: metaJson }),
      },
      update: {
        source: input.source,
        ...(metaJson == null ? {} : { meta: metaJson }),
      },
    });
    return mapThread(row);
  }

  async insertTrigger(input: {
    readonly userId: string;
    readonly threadId: string;
    readonly source: string;
    readonly sourceEventId: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly disposition: TriggerDisposition;
    readonly receivedAt: Date;
  }): Promise<AgentTriggerRecord> {
    const row = await this.prisma.orm.AgentTrigger.create({
      userId: input.userId,
      threadId: input.threadId,
      source: input.source,
      sourceEventId: input.sourceEventId,
      payload: toJsonValue(input.payload),
      disposition: input.disposition,
      receivedAt: input.receivedAt,
    });
    return mapTrigger(row);
  }

  async listThreadIdsWithQueuedTriggers(): Promise<readonly string[]> {
    const rows = await this.prisma.orm.AgentTrigger.where({
      disposition: 'queued',
    })
      .select('threadId')
      .distinct('threadId')
      .all();
    return rows.map((row) => row.threadId);
  }

  async listQueuedTriggers(
    threadId: string,
  ): Promise<readonly AgentTriggerRecord[]> {
    const rows = await this.prisma.orm.AgentTrigger.where({
      threadId,
      disposition: 'queued',
    })
      .orderBy((row) => row.receivedAt.asc())
      .all();
    return rows.map(mapTrigger);
  }

  async threadAcceptedSince(threadId: string, since: Date): Promise<boolean> {
    const result = await this.prisma.orm.AgentTicket.where((ticket) =>
      ticket.createdAt.gte(since),
    )
      .where((ticket) => ticket.eval.some({ threadId }))
      .aggregate((agg) => ({ n: agg.count() }));
    return result.n > 0;
  }

  async markTriggersDisposition(
    triggerIds: readonly string[],
    disposition: TriggerDisposition,
    filterReason?: string | null,
  ): Promise<void> {
    if (triggerIds.length === 0) {
      return;
    }
    await this.prisma.orm.AgentTrigger.where((trigger) =>
      trigger.id.in([...triggerIds]),
    ).updateAndCount({
      disposition,
      ...(filterReason === undefined ? {} : { filterReason }),
    });
  }

  async createEval(input: {
    readonly userId: string;
    readonly threadId: string;
    readonly triggerIds: readonly string[];
    readonly primaryTriggerId: string;
  }): Promise<AgentEvalRecord> {
    const row = await this.prisma.orm.AgentEval.create({
      userId: input.userId,
      threadId: input.threadId,
      triggerIds: [...input.triggerIds],
      primaryTriggerId: input.primaryTriggerId,
      status: 'open',
    });
    return mapEval(row);
  }

  async decideEval(input: {
    readonly evalId: string;
    readonly decision: EvalDecision;
    readonly decisionReason: Readonly<Record<string, unknown>>;
  }): Promise<AgentEvalRecord> {
    const row = await this.prisma.orm.AgentEval.where({
      id: input.evalId,
    }).updateFirst({
      status: 'decided',
      decision: input.decision,
      decisionReason: toJsonValue(input.decisionReason),
      decidedAt: new Date(),
    });
    if (row == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: `eval not found: ${input.evalId}`,
        }),
      );
    }
    return mapEval(row);
  }

  async createTicket(input: {
    readonly userId: string;
    readonly evalId: string;
    readonly originTriggerId: string;
    readonly mandateVia: MandateVia;
    readonly mandateMeta: Readonly<Record<string, unknown>> | null;
  }): Promise<AgentTicketRecord> {
    const metaJson =
      input.mandateMeta == null ? null : toJsonValue(input.mandateMeta);
    const row = await this.prisma.orm.AgentTicket.create({
      userId: input.userId,
      evalId: input.evalId,
      originTriggerId: input.originTriggerId,
      mandateVia: input.mandateVia,
      ...(metaJson == null ? {} : { mandateMeta: metaJson }),
      assignments: (assignments) => assignments.create({ status: 'pending' }),
    });
    return mapTicket(row);
  }

  async subscribe(input: {
    readonly ticketId: string;
    readonly threadId: string;
    readonly kind: SubscriptionKind;
  }): Promise<AgentSubscriptionRecord> {
    const row = await this.prisma.orm.AgentSubscription.upsert({
      conflictOn: ['ticketId', 'threadId'],
      create: {
        ticketId: input.ticketId,
        threadId: input.threadId,
        kind: input.kind,
      },
      update: { kind: input.kind },
    });
    return {
      ticketId: row.ticketId,
      threadId: row.threadId,
      kind: narrowRequired(row.kind, isSubscriptionKind, 'subscription kind'),
      createdAt: row.createdAt,
    };
  }

  async unsubscribe(ticketId: string, threadId: string): Promise<void> {
    await this.prisma.orm.AgentSubscription.where({
      ticketId,
      threadId,
    }).deleteAndCount();
  }

  async listOpenFollowupTicketIds(
    threadId: string,
  ): Promise<readonly string[]> {
    const rows = await this.prisma.orm.AgentSubscription.where({
      threadId,
      kind: 'followup',
    })
      .where((subscription) => subscription.ticket.some({ stage: 'open' }))
      .select('ticketId')
      .all();
    return rows.map((row) => row.ticketId);
  }

  async hasFollowupSubscription(
    ticketId: string,
    threadId: string,
  ): Promise<boolean> {
    const row = await this.prisma.orm.AgentSubscription.where({
      ticketId,
      threadId,
    })
      .select('kind')
      .first();
    return row?.kind === 'followup';
  }

  async listPendingAssignments(): Promise<readonly AgentAssignmentRecord[]> {
    const rows = await this.prisma.orm.AgentAssignment.where({
      status: 'pending',
    })
      .orderBy((row) => row.createdAt.asc())
      .all();
    return rows.map(mapAssignment);
  }

  async findActiveAssignment(
    ticketId: string,
  ): Promise<AgentAssignmentRecord | null> {
    const row = await this.prisma.orm.AgentAssignment.where({ ticketId })
      .where((assignment) => assignment.status.neq('ended'))
      .orderBy((assignment) => assignment.createdAt.desc())
      .first();
    return row == null ? null : mapAssignment(row);
  }

  async createAssignment(ticketId: string): Promise<AgentAssignmentRecord> {
    const row = await this.prisma.orm.AgentAssignment.create({
      ticketId,
      status: 'pending',
    });
    return mapAssignment(row);
  }

  async listThreadIdsWithRoutedTriggers(): Promise<readonly string[]> {
    const rows = await this.prisma.orm.AgentTrigger.where({
      disposition: 'routed',
    })
      .select('threadId')
      .distinct('threadId')
      .all();
    return rows.map((row) => row.threadId);
  }

  async listRoutedTriggers(
    threadId: string,
  ): Promise<readonly AgentTriggerRecord[]> {
    const rows = await this.prisma.orm.AgentTrigger.where({
      threadId,
      disposition: 'routed',
    })
      .orderBy((row) => row.receivedAt.asc())
      .all();
    return rows.map(mapTrigger);
  }

  async bindWorkerSession(
    ticketId: string,
    workerSessionId: string,
  ): Promise<void> {
    const updated = await this.prisma.orm.AgentTicket.where({
      id: ticketId,
    }).updateAndCount({ workerSessionId });
    ensureTicketUpdated(updated, ticketId);
  }

  async startAssignment(assignmentId: string): Promise<AgentAssignmentRecord> {
    const existing = await this.prisma.orm.AgentAssignment.where({
      id: assignmentId,
    }).first();
    if (existing == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: `assignment not found: ${assignmentId}`,
        }),
      );
    }
    if (existing.status === 'running') {
      return mapAssignment(existing);
    }
    const row = await this.prisma.orm.AgentAssignment.where({
      id: assignmentId,
    }).updateFirst({
      status: 'running',
      startedAt: existing.startedAt ?? new Date(),
    });
    if (row == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: `assignment not found: ${assignmentId}`,
        }),
      );
    }
    return mapAssignment(row);
  }

  async reportAssignment(input: {
    readonly assignmentId: string;
    readonly kind: ReportKind;
    readonly report: Readonly<Record<string, unknown>>;
    readonly end?: boolean;
  }): Promise<AgentAssignmentRecord> {
    const end = input.end === true;
    const row = await this.prisma.orm.AgentAssignment.where({
      id: input.assignmentId,
    }).updateFirst({
      latestReportKind: input.kind,
      latestReport: toJsonValue(input.report),
      ...(end ? { status: 'ended', endedAt: new Date() } : {}),
    });
    if (row == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: `assignment not found: ${input.assignmentId}`,
        }),
      );
    }
    return mapAssignment(row);
  }

  async listRunningAssignmentsStartedBefore(
    before: Date,
  ): Promise<readonly AgentAssignmentRecord[]> {
    const rows = await this.prisma.orm.AgentAssignment.where({
      status: 'running',
    })
      .where((assignment) => assignment.startedAt.lt(before))
      .orderBy((assignment) => assignment.startedAt.asc())
      .all();
    return rows.map(mapAssignment);
  }

  async blockTicket(ticketId: string, reason: string): Promise<void> {
    const updated = await this.prisma.orm.AgentTicket.where({
      id: ticketId,
    }).updateAndCount({
      stage: 'blocked',
      endedReason: reason,
    });
    if (updated === 0) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
          detail: `Agent ticket ${ticketId} was not found.`,
        }),
      );
    }
  }

  async closeTicket(
    ticketId: string,
    endedOutcome: 'closed' | 'dropped',
    reason?: string | null,
  ): Promise<void> {
    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.AgentSubscription.where({
        ticketId,
      }).deleteAndCount();
      const updated = await tx.orm.public.AgentTicket.where({
        id: ticketId,
      }).updateAndCount({
        stage: 'ended',
        endedAt: new Date(),
        endedOutcome,
        endedReason: reason ?? null,
      });
      if (updated === 0) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
            detail: `Agent ticket ${ticketId} was not found.`,
          }),
        );
      }
    });
  }

  async countFailedAssignments(ticketId: string): Promise<number> {
    const result = await this.prisma.orm.AgentAssignment.where({
      ticketId,
      status: 'ended',
      latestReportKind: 'failed',
    }).aggregate((agg) => ({ n: agg.count() }));
    return result.n;
  }

  async deleteFilteredTriggersBefore(before: Date): Promise<number> {
    return this.prisma.orm.AgentTrigger.where({
      disposition: 'filtered',
    })
      .where((trigger) => trigger.receivedAt.lt(before))
      .deleteAndCount();
  }
}

function mapThread(row: AgentThread): AgentThreadRecord {
  return {
    id: row.id,
    userId: row.userId,
    key: row.key,
    source: row.source,
    meta: asRecord(row.meta),
    expiredEvalCount: row.expiredEvalCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function ensureTicketUpdated(updated: number, ticketId: string): void {
  if (updated > 0) return;
  throw new DomainFailureException(
    createDomainFailure({
      kind: 'internal',
      code: 'INTERNAL_ERROR',
      detail: `Ticket not found during update: ${ticketId}`,
    }),
  );
}

function mapTrigger(row: AgentTrigger): AgentTriggerRecord {
  return {
    id: row.id,
    userId: row.userId,
    threadId: row.threadId,
    source: row.source,
    sourceEventId: row.sourceEventId,
    payload: asRecord(row.payload) ?? {},
    disposition: narrowRequired(
      row.disposition,
      isTriggerDisposition,
      'trigger disposition',
    ),
    filterReason: row.filterReason,
    receivedAt: row.receivedAt,
  };
}

function mapEval(row: AgentEval): AgentEvalRecord {
  return {
    id: row.id,
    userId: row.userId,
    threadId: row.threadId,
    triggerIds: [...row.triggerIds],
    primaryTriggerId: row.primaryTriggerId,
    status: narrowRequired(row.status, isEvalStatus, 'eval status'),
    candidateDeliveredAt: row.candidateDeliveredAt,
    deadlineAt: row.deadlineAt,
    decision: narrowOptional(row.decision, isEvalDecision, 'eval decision'),
    decisionReason: asRecord(row.decisionReason),
    decidedAt: row.decidedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapTicket(row: AgentTicket): AgentTicketRecord {
  return {
    id: row.id,
    userId: row.userId,
    evalId: row.evalId,
    originTriggerId: row.originTriggerId,
    mandateVia: narrowRequired(row.mandateVia, isMandateVia, 'mandate via'),
    mandateMeta: asRecord(row.mandateMeta),
    stage: narrowRequired(row.stage, isTicketStage, 'ticket stage'),
    workerSessionId: row.workerSessionId,
    endedAt: row.endedAt,
    endedOutcome: row.endedOutcome,
    endedReason: row.endedReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapAssignment(row: AgentAssignment): AgentAssignmentRecord {
  return {
    id: row.id,
    ticketId: row.ticketId,
    status: narrowRequired(row.status, isAssignmentStatus, 'assignment status'),
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    latestReportKind: narrowOptional(
      row.latestReportKind,
      isReportKind,
      'report kind',
    ),
    latestReport: asRecord(row.latestReport),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const record: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    record[key] = entry;
  }
  return record;
}
