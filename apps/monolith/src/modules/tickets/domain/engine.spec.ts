import { describe, expect, it } from 'vitest';

import { MemoryAgentDispatchStore } from '../infrastructure/persistence/memory-store.js';
import { AgentDispatchEngine } from './engine.js';

describe('AgentDispatchEngine', () => {
  it('stores a new trigger as queued and dedupes by source event', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = new AgentDispatchEngine(store);

    const first = await engine.receive({
      userId: 'user-1',
      source: 'reminder',
      sourceEventId: 'evt-1',
      threadKey: 'reminder:r1',
      payload: { reminderId: 'r1' },
    });
    const second = await engine.receive({
      userId: 'user-1',
      source: 'reminder',
      sourceEventId: 'evt-1',
      threadKey: 'reminder:r1',
      payload: { reminderId: 'r1' },
    });

    expect(first).toBe('stored');
    expect(second).toBe('duplicate');
    expect(store.queuedCount()).toBe(1);
  });

  it('evaluateDue does not change queued triggers (zero model, Phase A)', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = new AgentDispatchEngine(store);

    await engine.receive({
      userId: 'user-1',
      source: 'record',
      sourceEventId: 'evt-2',
      threadKey: 'record:day-1',
      payload: { recordId: 'rec-1' },
    });

    await engine.evaluateDue();

    expect(store.queuedCount()).toBe(1);
  });
});
