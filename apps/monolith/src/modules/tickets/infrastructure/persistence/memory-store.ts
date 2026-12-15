import { randomUUID } from 'node:crypto';

import type {
  AgentThreadRecord,
  AgentTriggerRecord,
} from '../../domain/model.js';
import { AgentDispatchStore } from '../../domain/store.js';

/** In-memory Store for unit tests — not registered in Nest. */
export class MemoryAgentDispatchStore extends AgentDispatchStore {
  private readonly threads = new Map<string, AgentThreadRecord>();
  private readonly triggers = new Map<string, AgentTriggerRecord>();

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
    readonly disposition: AgentTriggerRecord['disposition'];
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

  /** Test helper. */
  queuedCount(): number {
    let count = 0;
    for (const trigger of this.triggers.values()) {
      if (trigger.disposition === 'queued') {
        count += 1;
      }
    }
    return count;
  }
}
