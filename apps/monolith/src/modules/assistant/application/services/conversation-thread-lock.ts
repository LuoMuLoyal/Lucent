import { Injectable } from '@nestjs/common';

/**
 * Per-conversation mutex for assistant thread mutations.
 *
 * Regeneration (LangGraph time travel) and proposal confirmation (HITL resume)
 * both read and write the same checkpointed thread. Without a lock two
 * overlapping requests can act on the same suspended state, so one decides on
 * stale proposals or overwrites the other's turn. Keying the queue by user +
 * conversation serializes only operations on the same thread; different
 * conversations still run concurrently.
 *
 * In-process only: Lucent serves a conversation from one process at a time; a
 * multi-instance deployment would need a distributed lock (same constraint as
 * the rest of the in-memory LangGraph checkpointer cache).
 */
@Injectable()
export class ConversationThreadLock {
  private readonly tails = new Map<string, Promise<unknown>>();

  run<T>(
    userId: string,
    conversationId: string,
    task: () => Promise<T>,
  ): Promise<T> {
    const key = `${userId}:${conversationId}`;
    const previous = this.tails.get(key) ?? Promise.resolve();
    const result = previous.catch(() => undefined).then(task);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) {
        this.tails.delete(key);
      }
    });
    return result;
  }
}
