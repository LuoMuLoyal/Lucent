import { Injectable } from '@nestjs/common';

import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  AgentAssignmentRecord,
  AgentEvalRecord,
  AgentSubscriptionRecord,
  AgentTicketRecord,
  AgentThreadRecord,
  AgentTriggerRecord,
  EvalDecision,
  MandateVia,
  ReportKind,
  SubscriptionKind,
  TriggerDisposition,
} from '../../domain/model.js';
import { AgentDispatchStore } from '../../domain/store.js';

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
    const row = await this.prisma.agentTrigger.findUnique({
      where: {
        userId_source_sourceEventId: { userId, source, sourceEventId },
      },
    });
    return row == null ? null : mapTrigger(row);
  }

  async findTriggerById(triggerId: string): Promise<AgentTriggerRecord | null> {
    const row = await this.prisma.agentTrigger.findUnique({
      where: { id: triggerId },
    });
    return row == null ? null : mapTrigger(row);
  }

  async findOpenTicket(ticketId: string): Promise<AgentTicketRecord | null> {
    const row = await this.prisma.agentTicket.findFirst({
      where: { id: ticketId, stage: 'open' },
    });
    return row == null ? null : mapTicket(row);
  }

  async upsertThread(input: {
    readonly userId: string;
    readonly key: string;
    readonly source: string;
    readonly meta: Readonly<Record<string, unknown>> | null;
  }): Promise<AgentThreadRecord> {
    const metaJson =
      input.meta == null ? null : (input.meta as Prisma.InputJsonValue);
    const row = await this.prisma.agentThread.upsert({
      where: {
        userId_key: { userId: input.userId, key: input.key },
      },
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
    const row = await this.prisma.agentTrigger.create({
      data: {
        userId: input.userId,
        threadId: input.threadId,
        source: input.source,
        sourceEventId: input.sourceEventId,
        payload: input.payload as Prisma.InputJsonValue,
        disposition: input.disposition,
        receivedAt: input.receivedAt,
      },
    });
    return mapTrigger(row);
  }

  async listThreadIdsWithQueuedTriggers(): Promise<readonly string[]> {
    const rows = await this.prisma.agentTrigger.findMany({
      where: { disposition: 'queued' },
      select: { threadId: true },
      distinct: ['threadId'],
    });
    return rows.map((row) => row.threadId);
  }

  async listQueuedTriggers(
    threadId: string,
  ): Promise<readonly AgentTriggerRecord[]> {
    const rows = await this.prisma.agentTrigger.findMany({
      where: { threadId, disposition: 'queued' },
      orderBy: { receivedAt: 'asc' },
    });
    return rows.map(mapTrigger);
  }

  async threadAcceptedSince(threadId: string, since: Date): Promise<boolean> {
    const count = await this.prisma.agentTicket.count({
      where: {
        createdAt: { gte: since },
        eval: { threadId },
      },
    });
    return count > 0;
  }

  async markTriggersDisposition(
    triggerIds: readonly string[],
    disposition: TriggerDisposition,
    filterReason?: string | null,
  ): Promise<void> {
    if (triggerIds.length === 0) {
      return;
    }
    await this.prisma.agentTrigger.updateMany({
      where: { id: { in: [...triggerIds] } },
      data: {
        disposition,
        ...(filterReason === undefined ? {} : { filterReason }),
      },
    });
  }

  async createEval(input: {
    readonly userId: string;
    readonly threadId: string;
    readonly triggerIds: readonly string[];
    readonly primaryTriggerId: string;
  }): Promise<AgentEvalRecord> {
    const row = await this.prisma.agentEval.create({
      data: {
        userId: input.userId,
        threadId: input.threadId,
        triggerIds: [...input.triggerIds],
        primaryTriggerId: input.primaryTriggerId,
        status: 'open',
      },
    });
    return mapEval(row);
  }

  async decideEval(input: {
    readonly evalId: string;
    readonly decision: EvalDecision;
    readonly decisionReason: Readonly<Record<string, unknown>>;
  }): Promise<AgentEvalRecord> {
    const row = await this.prisma.agentEval.update({
      where: { id: input.evalId },
      data: {
        status: 'decided',
        decision: input.decision,
        decisionReason: input.decisionReason as Prisma.InputJsonValue,
        decidedAt: new Date(),
      },
    });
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
      input.mandateMeta == null
        ? null
        : (input.mandateMeta as Prisma.InputJsonValue);
    const row = await this.prisma.agentTicket.create({
      data: {
        userId: input.userId,
        evalId: input.evalId,
        originTriggerId: input.originTriggerId,
        mandateVia: input.mandateVia,
        ...(metaJson == null ? {} : { mandateMeta: metaJson }),
        assignments: {
          create: { status: 'pending' },
        },
      },
    });
    return mapTicket(row);
  }

  async subscribe(input: {
    readonly ticketId: string;
    readonly threadId: string;
    readonly kind: SubscriptionKind;
  }): Promise<AgentSubscriptionRecord> {
    const row = await this.prisma.agentSubscription.upsert({
      where: {
        ticketId_threadId: {
          ticketId: input.ticketId,
          threadId: input.threadId,
        },
      },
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
      kind: row.kind as SubscriptionKind,
      createdAt: row.createdAt,
    };
  }

  async unsubscribe(ticketId: string, threadId: string): Promise<void> {
    await this.prisma.agentSubscription.deleteMany({
      where: { ticketId, threadId },
    });
  }

  async listOpenFollowupTicketIds(
    threadId: string,
  ): Promise<readonly string[]> {
    const rows = await this.prisma.agentSubscription.findMany({
      where: {
        threadId,
        kind: 'followup',
        ticket: { stage: 'open' },
      },
      select: { ticketId: true },
    });
    return rows.map((row) => row.ticketId);
  }

  async hasFollowupSubscription(
    ticketId: string,
    threadId: string,
  ): Promise<boolean> {
    const row = await this.prisma.agentSubscription.findUnique({
      where: {
        ticketId_threadId: { ticketId, threadId },
      },
    });
    return row != null && row.kind === 'followup';
  }

  async listPendingAssignments(): Promise<readonly AgentAssignmentRecord[]> {
    const rows = await this.prisma.agentAssignment.findMany({
      where: { status: 'pending' },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapAssignment);
  }

  async findActiveAssignment(
    ticketId: string,
  ): Promise<AgentAssignmentRecord | null> {
    const row = await this.prisma.agentAssignment.findFirst({
      where: { ticketId, status: { not: 'ended' } },
      orderBy: { createdAt: 'desc' },
    });
    return row == null ? null : mapAssignment(row);
  }

  async createAssignment(ticketId: string): Promise<AgentAssignmentRecord> {
    const row = await this.prisma.agentAssignment.create({
      data: { ticketId, status: 'pending' },
    });
    return mapAssignment(row);
  }

  async listThreadIdsWithRoutedTriggers(): Promise<readonly string[]> {
    const rows = await this.prisma.agentTrigger.findMany({
      where: { disposition: 'routed' },
      select: { threadId: true },
      distinct: ['threadId'],
    });
    return rows.map((row) => row.threadId);
  }

  async listRoutedTriggers(
    threadId: string,
  ): Promise<readonly AgentTriggerRecord[]> {
    const rows = await this.prisma.agentTrigger.findMany({
      where: { threadId, disposition: 'routed' },
      orderBy: { receivedAt: 'asc' },
    });
    return rows.map(mapTrigger);
  }

  async bindWorkerSession(
    ticketId: string,
    workerSessionId: string,
  ): Promise<void> {
    await this.prisma.agentTicket.update({
      where: { id: ticketId },
      data: { workerSessionId },
    });
  }

  async startAssignment(assignmentId: string): Promise<AgentAssignmentRecord> {
    const existing = await this.prisma.agentAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (existing == null) {
      throw new TypeError(`assignment not found: ${assignmentId}`);
    }
    if (existing.status === 'running') {
      return mapAssignment(existing);
    }
    const row = await this.prisma.agentAssignment.update({
      where: { id: assignmentId },
      data: {
        status: 'running',
        startedAt: existing.startedAt ?? new Date(),
      },
    });
    return mapAssignment(row);
  }

  async reportAssignment(input: {
    readonly assignmentId: string;
    readonly kind: ReportKind;
    readonly report: Readonly<Record<string, unknown>>;
    readonly end?: boolean;
  }): Promise<AgentAssignmentRecord> {
    const end = input.end === true;
    const row = await this.prisma.agentAssignment.update({
      where: { id: input.assignmentId },
      data: {
        latestReportKind: input.kind,
        latestReport: input.report as Prisma.InputJsonValue,
        ...(end ? { status: 'ended', endedAt: new Date() } : {}),
      },
    });
    return mapAssignment(row);
  }

  async listRunningAssignmentsStartedBefore(
    before: Date,
  ): Promise<readonly AgentAssignmentRecord[]> {
    const rows = await this.prisma.agentAssignment.findMany({
      where: {
        status: 'running',
        startedAt: { lt: before },
      },
      orderBy: { startedAt: 'asc' },
    });
    return rows.map(mapAssignment);
  }

  async blockTicket(ticketId: string, reason: string): Promise<void> {
    await this.prisma.agentTicket.update({
      where: { id: ticketId },
      data: {
        stage: 'blocked',
        endedReason: reason,
      },
    });
  }

  async closeTicket(
    ticketId: string,
    endedOutcome: 'closed' | 'dropped',
    reason?: string | null,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.agentSubscription.deleteMany({ where: { ticketId } }),
      this.prisma.agentTicket.update({
        where: { id: ticketId },
        data: {
          stage: 'ended',
          endedAt: new Date(),
          endedOutcome,
          endedReason: reason ?? null,
        },
      }),
    ]);
  }

  async countFailedAssignments(ticketId: string): Promise<number> {
    return this.prisma.agentAssignment.count({
      where: {
        ticketId,
        status: 'ended',
        latestReportKind: 'failed',
      },
    });
  }

  async deleteFilteredTriggersBefore(before: Date): Promise<number> {
    const result = await this.prisma.agentTrigger.deleteMany({
      where: {
        disposition: 'filtered',
        receivedAt: { lt: before },
      },
    });
    return result.count;
  }
}

function mapThread(row: {
  id: string;
  userId: string;
  key: string;
  source: string;
  meta: unknown;
  expiredEvalCount: number;
  createdAt: Date;
  updatedAt: Date;
}): AgentThreadRecord {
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

function mapTrigger(row: {
  id: string;
  userId: string;
  threadId: string;
  source: string;
  sourceEventId: string;
  payload: unknown;
  disposition: string;
  filterReason: string | null;
  receivedAt: Date;
}): AgentTriggerRecord {
  return {
    id: row.id,
    userId: row.userId,
    threadId: row.threadId,
    source: row.source,
    sourceEventId: row.sourceEventId,
    payload: asRecord(row.payload) ?? {},
    disposition: row.disposition as TriggerDisposition,
    filterReason: row.filterReason,
    receivedAt: row.receivedAt,
  };
}

function mapEval(row: {
  id: string;
  userId: string;
  threadId: string;
  triggerIds: string[];
  primaryTriggerId: string;
  status: string;
  candidateDeliveredAt: Date | null;
  deadlineAt: Date | null;
  decision: string | null;
  decisionReason: unknown;
  decidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): AgentEvalRecord {
  return {
    id: row.id,
    userId: row.userId,
    threadId: row.threadId,
    triggerIds: row.triggerIds,
    primaryTriggerId: row.primaryTriggerId,
    status: row.status as AgentEvalRecord['status'],
    candidateDeliveredAt: row.candidateDeliveredAt,
    deadlineAt: row.deadlineAt,
    decision: row.decision as AgentEvalRecord['decision'],
    decisionReason: asRecord(row.decisionReason),
    decidedAt: row.decidedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapTicket(row: {
  id: string;
  userId: string;
  evalId: string;
  originTriggerId: string;
  mandateVia: string;
  mandateMeta: unknown;
  stage: string;
  workerSessionId: string | null;
  endedAt: Date | null;
  endedOutcome: string | null;
  endedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}): AgentTicketRecord {
  return {
    id: row.id,
    userId: row.userId,
    evalId: row.evalId,
    originTriggerId: row.originTriggerId,
    mandateVia: row.mandateVia as MandateVia,
    mandateMeta: asRecord(row.mandateMeta),
    stage: row.stage as AgentTicketRecord['stage'],
    workerSessionId: row.workerSessionId,
    endedAt: row.endedAt,
    endedOutcome: row.endedOutcome,
    endedReason: row.endedReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapAssignment(row: {
  id: string;
  ticketId: string;
  status: string;
  startedAt: Date | null;
  endedAt: Date | null;
  latestReportKind: string | null;
  latestReport: unknown;
  createdAt: Date;
  updatedAt: Date;
}): AgentAssignmentRecord {
  return {
    id: row.id,
    ticketId: row.ticketId,
    status: row.status as AgentAssignmentRecord['status'],
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    latestReportKind:
      row.latestReportKind as AgentAssignmentRecord['latestReportKind'],
    latestReport: asRecord(row.latestReport),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Readonly<Record<string, unknown>>;
}
