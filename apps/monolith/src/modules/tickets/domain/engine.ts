import type { ReceiveResult, ReceiveTriggerInput } from './model.js';
import type { AgentDispatchStore } from './store.js';

/**
 * Synchronous command surface for wake dispatch.
 *
 * Phase A: `receive` persists a Trigger on its Thread; `evaluateDue` is a
 * no-op that must not call a model. Gate, Eval batching, and Assessor land
 * in later phases — Passes still ticks `evaluateDue` so the idle path stays
 * zero-token.
 */
export class AgentDispatchEngine {
  constructor(private readonly store: AgentDispatchStore) {}

  async receive(input: ReceiveTriggerInput): Promise<ReceiveResult> {
    const existing = await this.store.findTriggerBySourceEvent(
      input.userId,
      input.source,
      input.sourceEventId,
    );
    if (existing != null) {
      return 'duplicate';
    }

    const thread = await this.store.upsertThread({
      userId: input.userId,
      key: input.threadKey,
      source: input.source,
      meta: input.threadMeta ?? null,
    });

    await this.store.insertTrigger({
      userId: input.userId,
      threadId: thread.id,
      source: input.source,
      sourceEventId: input.sourceEventId,
      payload: input.payload,
      disposition: 'queued',
      receivedAt: input.receivedAt ?? new Date(),
    });

    return 'stored';
  }

  /**
   * Advance due work without waking a model.
   *
   * Phase A intentionally does nothing: queued Triggers wait for Gate/Eval.
   * The method exists so Passes can call it every tick and tests can assert
   * the idle path stays model-free.
   */
  async evaluateDue(): Promise<void> {
    // Phase B: open Evals for threads with queued Triggers, run Gate, wake Assessor.
  }
}
