import { randomUUID } from 'node:crypto';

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

/** Test-only in-memory Store. Not a Nest provider; application specs only. */
export class MemoryAgentDispatchStore extends AgentDispatchStore {
  private readonly threads = new Map<string, AgentThreadRecord>();
  private readonly triggers = new Map<string, AgentTriggerRecord>();
  private readonly evals = new Map<string, AgentEvalRecord>();
  private readonly tickets = new Map<string, AgentTicketRecord>();
  private readonly subscriptions = new Map<string, AgentSubscriptionRecord>();
  private readonly assignments = new Map<string, AgentAssignmentRecord>();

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

  findTriggerById(triggerId: string): Promise<AgentTriggerRecord | null> {
    return Promise.resolve(this.triggers.get(triggerId) ?? null);
  }

  findOpenTicket(ticketId: string): Promise<AgentTicketRecord | null> {
    const ticket = this.tickets.get(ticketId);
    if (ticket == null || ticket.stage !== 'open') {
      return Promise.resolve(null);
    }
    return Promise.resolve(ticket);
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
    const nowAssignment = new Date();
    const assignment: AgentAssignmentRecord = {
      id: randomUUID(),
      ticketId: record.id,
      status: 'pending',
      startedAt: null,
      endedAt: null,
      latestReportKind: null,
      latestReport: null,
      createdAt: nowAssignment,
      updatedAt: nowAssignment,
    };
    this.assignments.set(assignment.id, assignment);
    return Promise.resolve(record);
  }

  subscribe(input: {
    readonly ticketId: string;
    readonly threadId: string;
    readonly kind: SubscriptionKind;
  }): Promise<AgentSubscriptionRecord> {
    const key = `${input.ticketId}\0${input.threadId}`;
    const record: AgentSubscriptionRecord = {
      ticketId: input.ticketId,
      threadId: input.threadId,
      kind: input.kind,
      createdAt: new Date(),
    };
    this.subscriptions.set(key, record);
    return Promise.resolve(record);
  }

  unsubscribe(ticketId: string, threadId: string): Promise<void> {
    this.subscriptions.delete(`${ticketId}\0${threadId}`);
    return Promise.resolve();
  }

  listOpenFollowupTicketIds(threadId: string): Promise<readonly string[]> {
    const ids: string[] = [];
    for (const sub of this.subscriptions.values()) {
      if (sub.threadId !== threadId || sub.kind !== 'followup') {
        continue;
      }
      const ticket = this.tickets.get(sub.ticketId);
      if (ticket != null && ticket.stage === 'open') {
        ids.push(sub.ticketId);
      }
    }
    return Promise.resolve(ids);
  }

  hasFollowupSubscription(
    ticketId: string,
    threadId: string,
  ): Promise<boolean> {
    const sub = this.subscriptions.get(`${ticketId}\0${threadId}`);
    return Promise.resolve(sub != null && sub.kind === 'followup');
  }

  listPendingAssignments(): Promise<readonly AgentAssignmentRecord[]> {
    return Promise.resolve(
      [...this.assignments.values()].filter((a) => a.status === 'pending'),
    );
  }

  findActiveAssignment(
    ticketId: string,
  ): Promise<AgentAssignmentRecord | null> {
    for (const assignment of this.assignments.values()) {
      if (assignment.ticketId === ticketId && assignment.status !== 'ended') {
        return Promise.resolve(assignment);
      }
    }
    return Promise.resolve(null);
  }

  createAssignment(ticketId: string): Promise<AgentAssignmentRecord> {
    const now = new Date();
    const record: AgentAssignmentRecord = {
      id: randomUUID(),
      ticketId,
      status: 'pending',
      startedAt: null,
      endedAt: null,
      latestReportKind: null,
      latestReport: null,
      createdAt: now,
      updatedAt: now,
    };
    this.assignments.set(record.id, record);
    return Promise.resolve(record);
  }

  listThreadIdsWithRoutedTriggers(): Promise<readonly string[]> {
    const ids = new Set<string>();
    for (const trigger of this.triggers.values()) {
      if (trigger.disposition === 'routed') {
        ids.add(trigger.threadId);
      }
    }
    return Promise.resolve([...ids]);
  }

  listRoutedTriggers(threadId: string): Promise<readonly AgentTriggerRecord[]> {
    const rows = [...this.triggers.values()]
      .filter((t) => t.threadId === threadId && t.disposition === 'routed')
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
    return Promise.resolve(rows);
  }

  bindWorkerSession(ticketId: string, workerSessionId: string): Promise<void> {
    const ticket = this.tickets.get(ticketId);
    if (ticket == null) {
      return Promise.resolve();
    }
    this.tickets.set(ticketId, {
      ...ticket,
      workerSessionId,
      updatedAt: new Date(),
    });
    return Promise.resolve();
  }

  startAssignment(assignmentId: string): Promise<AgentAssignmentRecord> {
    const existing = this.assignments.get(assignmentId);
    if (existing == null) {
      return Promise.reject(
        new TypeError(`assignment not found: ${assignmentId}`),
      );
    }
    if (existing.status === 'running') {
      return Promise.resolve(existing);
    }
    const updated: AgentAssignmentRecord = {
      ...existing,
      status: 'running',
      startedAt: existing.startedAt ?? new Date(),
      updatedAt: new Date(),
    };
    this.assignments.set(updated.id, updated);
    return Promise.resolve(updated);
  }

  reportAssignment(input: {
    readonly assignmentId: string;
    readonly kind: ReportKind;
    readonly report: Readonly<Record<string, unknown>>;
    readonly end?: boolean;
  }): Promise<AgentAssignmentRecord> {
    const existing = this.assignments.get(input.assignmentId);
    if (existing == null) {
      return Promise.reject(
        new TypeError(`assignment not found: ${input.assignmentId}`),
      );
    }
    const end = input.end === true;
    const updated: AgentAssignmentRecord = {
      ...existing,
      latestReportKind: input.kind,
      latestReport: input.report,
      status: end ? 'ended' : existing.status,
      endedAt: end ? new Date() : existing.endedAt,
      updatedAt: new Date(),
    };
    this.assignments.set(updated.id, updated);
    return Promise.resolve(updated);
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

  routedCount(): number {
    let count = 0;
    for (const trigger of this.triggers.values()) {
      if (trigger.disposition === 'routed') {
        count += 1;
      }
    }
    return count;
  }

  subscriptionCount(): number {
    return this.subscriptions.size;
  }

  /** Latest trigger id (for handback tests). Equal timestamps keep the later insert. */
  lastTriggerId(): string | null {
    let latest: AgentTriggerRecord | null = null;
    for (const trigger of this.triggers.values()) {
      if (
        latest == null ||
        trigger.receivedAt.getTime() >= latest.receivedAt.getTime()
      ) {
        latest = trigger;
      }
    }
    return latest?.id ?? null;
  }

  lastTicketId(): string | null {
    let latest: AgentTicketRecord | null = null;
    for (const ticket of this.tickets.values()) {
      if (
        latest == null ||
        ticket.createdAt.getTime() >= latest.createdAt.getTime()
      ) {
        latest = ticket;
      }
    }
    return latest?.id ?? null;
  }

  assignmentCount(): number {
    return this.assignments.size;
  }

  endedAssignmentCount(): number {
    let count = 0;
    for (const assignment of this.assignments.values()) {
      if (assignment.status === 'ended') {
        count += 1;
      }
    }
    return count;
  }

  deliveredCount(): number {
    let count = 0;
    for (const trigger of this.triggers.values()) {
      if (trigger.disposition === 'delivered') {
        count += 1;
      }
    }
    return count;
  }

  workerSessionId(ticketId: string): string | null {
    return this.tickets.get(ticketId)?.workerSessionId ?? null;
  }

  listRunningAssignmentsStartedBefore(
    before: Date,
  ): Promise<readonly AgentAssignmentRecord[]> {
    return Promise.resolve(
      [...this.assignments.values()].filter(
        (a) =>
          a.status === 'running' &&
          a.startedAt != null &&
          a.startedAt.getTime() < before.getTime(),
      ),
    );
  }

  blockTicket(ticketId: string, reason: string): Promise<void> {
    const ticket = this.tickets.get(ticketId);
    if (ticket == null) {
      return Promise.resolve();
    }
    this.tickets.set(ticketId, {
      ...ticket,
      stage: 'blocked',
      endedReason: reason,
      updatedAt: new Date(),
    });
    return Promise.resolve();
  }

  closeTicket(
    ticketId: string,
    endedOutcome: 'closed' | 'dropped',
    reason?: string | null,
  ): Promise<void> {
    for (const key of [...this.subscriptions.keys()]) {
      if (key.startsWith(`${ticketId}\0`)) {
        this.subscriptions.delete(key);
      }
    }
    const ticket = this.tickets.get(ticketId);
    if (ticket == null) {
      return Promise.resolve();
    }
    this.tickets.set(ticketId, {
      ...ticket,
      stage: 'ended',
      endedAt: new Date(),
      endedOutcome,
      endedReason: reason ?? null,
      updatedAt: new Date(),
    });
    return Promise.resolve();
  }

  deleteFilteredTriggersBefore(before: Date): Promise<number> {
    let removed = 0;
    for (const [id, trigger] of [...this.triggers.entries()]) {
      if (
        trigger.disposition === 'filtered' &&
        trigger.receivedAt.getTime() < before.getTime()
      ) {
        this.triggers.delete(id);
        removed += 1;
      }
    }
    return Promise.resolve(removed);
  }

  ticketStage(ticketId: string): string | null {
    return this.tickets.get(ticketId)?.stage ?? null;
  }

  /** Test helper: force Assignment.startedAt into the past. */
  backdateAssignmentStart(assignmentId: string, startedAt: Date): void {
    const existing = this.assignments.get(assignmentId);
    if (existing == null) {
      return;
    }
    this.assignments.set(assignmentId, {
      ...existing,
      status: 'running',
      startedAt,
      updatedAt: new Date(),
    });
  }

  countFailedAssignments(ticketId: string): Promise<number> {
    let count = 0;
    for (const assignment of this.assignments.values()) {
      if (
        assignment.ticketId === ticketId &&
        assignment.status === 'ended' &&
        assignment.latestReportKind === 'failed'
      ) {
        count += 1;
      }
    }
    return Promise.resolve(count);
  }
}
