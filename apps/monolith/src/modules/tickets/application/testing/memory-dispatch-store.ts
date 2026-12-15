import { randomUUID } from 'node:crypto';

import type {
  AgentEvalRecord,
  AgentTicketRecord,
  AgentThreadRecord,
  AgentTriggerRecord,
  EvalDecision,
  MandateVia,
  TriggerDisposition,
} from '../../domain/model.js';
import { AgentDispatchStore } from '../../domain/store.js';

/** Test-only in-memory Store. Not a Nest provider; application specs only. */
export class MemoryAgentDispatchStore extends AgentDispatchStore {
  private readonly threads = new Map<string, AgentThreadRecord>();
  private readonly triggers = new Map<string, AgentTriggerRecord>();
  private readonly evals = new Map<string, AgentEvalRecord>();
  private readonly tickets = new Map<string, AgentTicketRecord>();

  findTriggerBySourceEvent(
    userId: string,
    source: string,
    sourceEventId: string,
  ): Promise<AgentTriggerRecord | null> {
    for (const trigger of this.triggers.values()) {
      if (
        trigger.userId === userId &&
        trigger.source === source &&
        trigger.sourceEventId === sourceEventId
      ) {
        return Promise.resolve(trigger);
      }
    }
    return Promise.resolve(null);
  }

  upsertThread(input: {
    readonly userId: string;
    readonly key: string;
    readonly source: string;
    readonly meta: Readonly<Record<string, unknown>> | null;
  }): Promise<AgentThreadRecord> {
    const mapKey = `${input.userId}\0${input.key}`;
    const existing = this.threads.get(mapKey);
    if (existing != null) {
      const updated: AgentThreadRecord = {
        ...existing,
        source: input.source,
        meta: input.meta,
        updatedAt: new Date(),
      };
      this.threads.set(mapKey, updated);
      return Promise.resolve(updated);
    }
    const now = new Date();
    const created: AgentThreadRecord = {
      id: randomUUID(),
      userId: input.userId,
      key: input.key,
      source: input.source,
      meta: input.meta,
      expiredEvalCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.threads.set(mapKey, created);
    return Promise.resolve(created);
  }

  insertTrigger(input: {
    readonly userId: string;
    readonly threadId: string;
    readonly source: string;
    readonly sourceEventId: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly disposition: TriggerDisposition;
    readonly receivedAt: Date;
  }): Promise<AgentTriggerRecord> {
    const record: AgentTriggerRecord = {
      id: randomUUID(),
      userId: input.userId,
      threadId: input.threadId,
      source: input.source,
      sourceEventId: input.sourceEventId,
      payload: input.payload,
      disposition: input.disposition,
      filterReason: null,
      receivedAt: input.receivedAt,
    };
    this.triggers.set(record.id, record);
    return Promise.resolve(record);
  }

  listThreadIdsWithQueuedTriggers(): Promise<readonly string[]> {
    const ids = new Set<string>();
    for (const trigger of this.triggers.values()) {
      if (trigger.disposition === 'queued') {
        ids.add(trigger.threadId);
      }
    }
    return Promise.resolve([...ids]);
  }

  listQueuedTriggers(threadId: string): Promise<readonly AgentTriggerRecord[]> {
    const rows = [...this.triggers.values()]
      .filter((t) => t.threadId === threadId && t.disposition === 'queued')
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    return Promise.resolve(rows);
  }

  threadAcceptedSince(threadId: string, since: Date): Promise<boolean> {
    for (const ticket of this.tickets.values()) {
      const evaluation = this.evals.get(ticket.evalId);
      if (
        evaluation?.threadId === threadId &&
        ticket.createdAt.getTime() >= since.getTime()
      ) {
        return Promise.resolve(true);
      }
    }
    return Promise.resolve(false);
  }

  markTriggersDisposition(
    triggerIds: readonly string[],
    disposition: TriggerDisposition,
    filterReason?: string | null,
  ): Promise<void> {
    for (const id of triggerIds) {
      const existing = this.triggers.get(id);
      if (existing == null) {
        continue;
      }
      this.triggers.set(id, {
        ...existing,
        disposition,
        filterReason:
          filterReason === undefined ? existing.filterReason : filterReason,
      });
    }
    return Promise.resolve();
  }

  createEval(input: {
    readonly userId: string;
    readonly threadId: string;
    readonly triggerIds: readonly string[];
    readonly primaryTriggerId: string;
  }): Promise<AgentEvalRecord> {
    const now = new Date();
    const record: AgentEvalRecord = {
      id: randomUUID(),
      userId: input.userId,
      threadId: input.threadId,
      triggerIds: [...input.triggerIds],
      primaryTriggerId: input.primaryTriggerId,
      status: 'open',
      candidateDeliveredAt: null,
      deadlineAt: null,
      decision: null,
      decisionReason: null,
      decidedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.evals.set(record.id, record);
    return Promise.resolve(record);
  }

  decideEval(input: {
    readonly evalId: string;
    readonly decision: EvalDecision;
    readonly decisionReason: Readonly<Record<string, unknown>>;
  }): Promise<AgentEvalRecord> {
    const existing = this.evals.get(input.evalId);
    if (existing == null) {
      // Test double invariant — production Prisma path updates by primary key.
      return Promise.reject(new TypeError(`eval not found: ${input.evalId}`));
    }
    const updated: AgentEvalRecord = {
      ...existing,
      status: 'decided',
      decision: input.decision,
      decisionReason: input.decisionReason,
      decidedAt: new Date(),
      updatedAt: new Date(),
    };
    this.evals.set(updated.id, updated);
    return Promise.resolve(updated);
  }

  createTicket(input: {
    readonly userId: string;
    readonly evalId: string;
    readonly originTriggerId: string;
    readonly mandateVia: MandateVia;
    readonly mandateMeta: Readonly<Record<string, unknown>> | null;
  }): Promise<AgentTicketRecord> {
    const now = new Date();
    const record: AgentTicketRecord = {
      id: randomUUID(),
      userId: input.userId,
      evalId: input.evalId,
      originTriggerId: input.originTriggerId,
      mandateVia: input.mandateVia,
      mandateMeta: input.mandateMeta,
      stage: 'open',
      workerSessionId: null,
      endedAt: null,
      endedOutcome: null,
      endedReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.tickets.set(record.id, record);
    return Promise.resolve(record);
  }

  /** Test helpers. */
  queuedCount(): number {
    let count = 0;
    for (const trigger of this.triggers.values()) {
      if (trigger.disposition === 'queued') {
        count += 1;
      }
    }
    return count;
  }

  ticketCount(): number {
    return this.tickets.size;
  }

  filteredCount(): number {
    let count = 0;
    for (const trigger of this.triggers.values()) {
      if (trigger.disposition === 'filtered') {
        count += 1;
      }
    }
    return count;
  }
}
