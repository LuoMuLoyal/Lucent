import { describe, expect, it, vi } from 'vitest';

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

describe('TicketPasses', () => {
  it('requests a pass after storing a trigger', async () => {
    const engine = buildEngine('stored');
    const passes = new TicketPasses(engine);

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
  });

  it('does not request a pass on duplicate', async () => {
    const engine = buildEngine('duplicate');
    const passes = new TicketPasses(engine);

    await passes.receive({
      userId: 'u1',
      source: 'reminder',
      sourceEventId: 'e1',
      threadKey: 'reminder:1',
      payload: {},
    });
    await Promise.resolve();

    expect(engine.evaluateDue).not.toHaveBeenCalled();
  });

  it('requests a pass after routing a follow-up', async () => {
    const engine = buildEngine('routed');
    const passes = new TicketPasses(engine);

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
  });

  it('coalesces concurrent request() into follow-up pumps', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const evaluateDue = vi.fn().mockImplementation(async () => {
      await gate;
    });
    const engine = {
      receive: vi.fn(),
      evaluateDue,
    } as unknown as AgentDispatchEngine;
    const passes = new TicketPasses(engine);

    const first = passes.pump();
    passes.request();
    passes.request();
    release();
    await first;
    await passes.pump();

    expect(evaluateDue.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
