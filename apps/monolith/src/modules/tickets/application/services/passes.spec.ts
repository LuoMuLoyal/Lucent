import { describe, expect, it, vi } from 'vitest';

import type { AgentDispatchStore } from '../../domain/store.js';
import type { AssignmentDispatcher } from './assignment-dispatcher.js';
import type { AssignmentHealth } from './assignment-health.js';
import type { AgentDispatchEngine } from './dispatch-engine.js';
import { TicketPasses } from './passes.js';

function buildEngine(
  receiveResult: 'stored' | 'duplicate' | 'routed' = 'stored',
): AgentDispatchEngine {
  return {
    receive: vi.fn().mockResolvedValue(receiveResult),
    evaluateDue: vi.fn().mockResolvedValue(undefined),
  } as unknown as AgentDispatchEngine;
}

function buildDispatcher(): AssignmentDispatcher {
  return {
    deliverDue: vi.fn().mockResolvedValue(undefined),
  } as unknown as AssignmentDispatcher;
}

function buildHealth(): AssignmentHealth {
  return {
    checkStale: vi.fn().mockResolvedValue(0),
  } as unknown as AssignmentHealth;
}

function buildStore(): AgentDispatchStore {
  return {
    deleteFilteredTriggersBefore: vi.fn().mockResolvedValue(0),
  } as unknown as AgentDispatchStore;
}

describe('TicketPasses', () => {
  it('requests a pass after storing a trigger', async () => {
    const engine = buildEngine('stored');
    const dispatcher = buildDispatcher();
    const health = buildHealth();
    const passes = new TicketPasses(engine, dispatcher, health, buildStore());

    await passes.receive({
      userId: 'u1',
      source: 'reminder',
      sourceEventId: 'e1',
      threadKey: 'reminder:1',
      payload: {},
    });
    await vi.waitFor(() => {
      expect(engine.evaluateDue).toHaveBeenCalled();
    });

    expect(engine.receive).toHaveBeenCalledTimes(1);
    expect(dispatcher.deliverDue).toHaveBeenCalled();
    expect(health.checkStale).toHaveBeenCalled();
  });

  it('does not request a pass on duplicate', async () => {
    const engine = buildEngine('duplicate');
    const dispatcher = buildDispatcher();
    const health = buildHealth();
    const passes = new TicketPasses(engine, dispatcher, health, buildStore());

    await passes.receive({
      userId: 'u1',
      source: 'reminder',
      sourceEventId: 'e1',
      threadKey: 'reminder:1',
      payload: {},
    });
    await Promise.resolve();

    expect(engine.evaluateDue).not.toHaveBeenCalled();
    expect(dispatcher.deliverDue).not.toHaveBeenCalled();
  });

  it('requests a pass after routing a follow-up', async () => {
    const engine = buildEngine('routed');
    const dispatcher = buildDispatcher();
    const health = buildHealth();
    const passes = new TicketPasses(engine, dispatcher, health, buildStore());

    await passes.receive({
      userId: 'u1',
      source: 'assistant_chat',
      sourceEventId: 'e2',
      threadKey: 'conversation:1',
      payload: { kind: 'explicit_request' },
    });
    await vi.waitFor(() => {
      expect(engine.evaluateDue).toHaveBeenCalled();
    });

    expect(engine.receive).toHaveBeenCalledTimes(1);
    expect(dispatcher.deliverDue).toHaveBeenCalled();
  });

  it('coalesces concurrent request() into follow-up pumps', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const evaluateDue = vi.fn().mockImplementation(async () => {
      await gate;
    });
    const deliverDue = vi.fn().mockResolvedValue(undefined);
    const checkStale = vi.fn().mockResolvedValue(0);
    const engine = {
      receive: vi.fn(),
      evaluateDue,
    } as unknown as AgentDispatchEngine;
    const dispatcher = {
      deliverDue,
    } as unknown as AssignmentDispatcher;
    const health = { checkStale } as unknown as AssignmentHealth;
    const passes = new TicketPasses(engine, dispatcher, health, buildStore());

    const first = passes.pump();
    passes.request();
    passes.request();
    release();
    await first;
    await passes.pump();

    expect(evaluateDue.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(deliverDue.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(checkStale.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
