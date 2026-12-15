import type {
  AgentEvalRecord,
  AgentSubscriptionRecord,
  AgentTicketRecord,
  AgentThreadRecord,
  AgentTriggerRecord,
  EvalDecision,
  MandateVia,
  SubscriptionKind,
  TriggerDisposition,
} from './model.js';

/**
 * Repository port for wake dispatch (domain owns the contract; Prisma
 * implements it under infrastructure/persistence).
 */
export abstract class AgentDispatchStore {
  abstract findTriggerBySourceEvent(
    userId: string,
    source: string,
    sourceEventId: string,
  ): Promise<AgentTriggerRecord | null>;

  abstract findTriggerById(
    triggerId: string,
  ): Promise<AgentTriggerRecord | null>;

  abstract findOpenTicket(ticketId: string): Promise<AgentTicketRecord | null>;

  abstract upsertThread(input: {
    readonly userId: string;
    readonly key: string;
    readonly source: string;
    readonly meta: Readonly<Record<string, unknown>> | null;
  }): Promise<AgentThreadRecord>;

  abstract insertTrigger(input: {
    readonly userId: string;
    readonly threadId: string;
    readonly source: string;
    readonly sourceEventId: string;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly disposition: TriggerDisposition;
    readonly receivedAt: Date;
  }): Promise<AgentTriggerRecord>;

  /** Threads that currently have at least one queued trigger. */
  abstract listThreadIdsWithQueuedTriggers(): Promise<readonly string[]>;

  abstract listQueuedTriggers(
    threadId: string,
  ): Promise<readonly AgentTriggerRecord[]>;

  abstract threadAcceptedSince(threadId: string, since: Date): Promise<boolean>;

  abstract markTriggersDisposition(
    triggerIds: readonly string[],
    disposition: TriggerDisposition,
    filterReason?: string | null,
  ): Promise<void>;

  abstract createEval(input: {
    readonly userId: string;
    readonly threadId: string;
    readonly triggerIds: readonly string[];
    readonly primaryTriggerId: string;
  }): Promise<AgentEvalRecord>;

  abstract decideEval(input: {
    readonly evalId: string;
    readonly decision: EvalDecision;
    readonly decisionReason: Readonly<Record<string, unknown>>;
  }): Promise<AgentEvalRecord>;

  abstract createTicket(input: {
    readonly userId: string;
    readonly evalId: string;
    readonly originTriggerId: string;
    readonly mandateVia: MandateVia;
    readonly mandateMeta: Readonly<Record<string, unknown>> | null;
  }): Promise<AgentTicketRecord>;

  abstract subscribe(input: {
    readonly ticketId: string;
    readonly threadId: string;
    readonly kind: SubscriptionKind;
  }): Promise<AgentSubscriptionRecord>;

  abstract unsubscribe(ticketId: string, threadId: string): Promise<void>;

  /** Open tickets with a followup subscription on this thread. */
  abstract listOpenFollowupTicketIds(
    threadId: string,
  ): Promise<readonly string[]>;

  abstract hasFollowupSubscription(
    ticketId: string,
    threadId: string,
  ): Promise<boolean>;
}
