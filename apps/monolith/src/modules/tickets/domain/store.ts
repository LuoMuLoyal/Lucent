import type { AgentThreadRecord, AgentTriggerRecord } from './model.js';

/**
 * Persistence port for the wake-dispatch Engine.
 *
 * Phase A only needs thread upsert + trigger insert with idempotency.
 * Eval / Ticket writers arrive with Gate and Assessor.
 */
export abstract class AgentDispatchStore {
  abstract findTriggerBySourceEvent(
    userId: string,
    source: string,
    sourceEventId: string,
  ): Promise<AgentTriggerRecord | null>;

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
    readonly disposition: AgentTriggerRecord['disposition'];
    readonly receivedAt: Date;
  }): Promise<AgentTriggerRecord>;
}
