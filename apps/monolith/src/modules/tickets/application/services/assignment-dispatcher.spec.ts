import { describe, expect, it, vi } from 'vitest';

import { MemoryAgentDispatchStore } from '../testing/memory-dispatch-store.js';
import {
  DEFAULT_GATE_POLICY,
  type GatePolicy,
} from '../../domain/policies/gate.js';
import type { TicketOutbox } from '../ports/ticket-outbox.js';
import type { DispatchPolicyReader } from '../ports/policy-reader.js';
import { AssignmentDispatcher } from './assignment-dispatcher.js';
import { AgentDispatchEngine } from './dispatch-engine.js';
import { RuleDispatchAssessor } from './rule-assessor.js';
import { StubWorkerRuntime } from './stub-worker-runtime.js';

function policyReader(
  policy: GatePolicy = DEFAULT_GATE_POLICY,
): DispatchPolicyReader {
  return {
    forUser: () => Promise.resolve(policy),
  };
}

function buildEngine(
  store: MemoryAgentDispatchStore,
  policy?: GatePolicy,
): AgentDispatchEngine {
  const resolved = policy ?? { ...DEFAULT_GATE_POLICY, cooldownMs: 0 };
  return new AgentDispatchEngine(
    store,
    policyReader(resolved),
    new RuleDispatchAssessor(),
  );
}

describe('AssignmentDispatcher', () => {
  it('runs stub Worker for pending Assignment, publishes, and closes the Ticket', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store);
    const published: unknown[] = [];
    const outbox: TicketOutbox = {
      publish: vi.fn((msg) => {
        published.push(msg);
        return Promise.resolve();
      }),
    };
    const dispatcher = new AssignmentDispatcher(
      store,
      new StubWorkerRuntime(),
      outbox,
      policyReader(),
    );

    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-1',
      threadKey: 'conversation:d1',
      payload: { kind: 'explicit_request' },
    });
    await engine.evaluateDue();
    expect(store.ticketCount()).toBe(1);
    expect(store.assignmentCount()).toBe(1);

    await dispatcher.deliverDue();

    expect(store.endedAssignmentCount()).toBe(1);
    const ticketId = store.lastTicketId();
    if (ticketId == null) {
      throw new TypeError('expected ticket');
    }
    expect(store.workerSessionId(ticketId)).toBe(`worker:${ticketId}`);
    expect(store.ticketStage(ticketId)).toBe('ended');
    expect(store.subscriptionCount()).toBe(0);
    expect(published).toHaveLength(1);
    expect(published[0]).toEqual(
      expect.objectContaining({
        userId: 'user-1',
        ticketId,
        kind: 'ready',
      }),
    );
  });

  it('delivers routed Triggers when Ticket is still open and FollowupGate admits', async () => {
    const store = new MemoryAgentDispatchStore();
    const proactive = {
      ...DEFAULT_GATE_POLICY,
      proactiveEnabled: true,
      cooldownMs: 0,
    };
    const engine = buildEngine(store, proactive);
    const outbox: TicketOutbox = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
    const worker = {
      run: vi
        .fn()
        .mockResolvedValueOnce({
          kind: 'progress',
          end: false,
          body: { summary: 'working' },
        })
        .mockResolvedValueOnce({
          kind: 'ready',
          end: true,
          body: { summary: 'done' },
        }),
    };
    const dispatcher = new AssignmentDispatcher(
      store,
      worker as never,
      outbox,
      policyReader(proactive),
    );

    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-open',
      threadKey: 'conversation:d2',
      payload: { kind: 'explicit_request' },
    });
    await engine.evaluateDue();

    const follow = await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-follow',
      threadKey: 'conversation:d2',
      payload: { kind: 'explicit_request', text: '补充' },
    });
    expect(follow).toBe('routed');
    expect(store.routedCount()).toBe(1);

    await dispatcher.deliverDue();

    expect(store.deliveredCount()).toBe(1);
    expect(store.routedCount()).toBe(0);
    // Pending Assignment stays active (end:false), then reused for the routed turn.
    expect(store.assignmentCount()).toBe(1);
    expect(worker.run).toHaveBeenCalledTimes(2);
    expect(outbox.publish).toHaveBeenCalledTimes(2);
  });

  it('filters routed Triggers when proactive is disabled', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store, {
      ...DEFAULT_GATE_POLICY,
      cooldownMs: 0,
    });
    const outbox: TicketOutbox = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
    const worker = {
      run: vi.fn().mockResolvedValue({
        kind: 'progress',
        end: false,
        body: { summary: 'working' },
      }),
    };
    const dispatcher = new AssignmentDispatcher(
      store,
      worker as never,
      outbox,
      policyReader(DEFAULT_GATE_POLICY),
    );

    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-open',
      threadKey: 'conversation:d3',
      payload: { kind: 'explicit_request' },
    });
    await engine.evaluateDue();
    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-follow',
      threadKey: 'conversation:d3',
      payload: { kind: 'explicit_request' },
    });

    await dispatcher.deliverDue();

    expect(store.routedCount()).toBe(0);
    // Origin pending still ran; follow-up filtered (not delivered).
    expect(store.deliveredCount()).toBe(0);
    expect(worker.run).toHaveBeenCalledTimes(1);
  });

  it('blocks a Ticket after repeated Assignment failures', async () => {
    const store = new MemoryAgentDispatchStore();
    const failingWorker = {
      run: vi.fn().mockResolvedValue({
        kind: 'failed',
        end: true,
        body: { reason: 'boom' },
      }),
    };
    const outbox: TicketOutbox = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
    const dispatcher = new AssignmentDispatcher(
      store,
      failingWorker as never,
      outbox,
      policyReader(),
    );

    const ticket = await store.createTicket({
      userId: 'user-1',
      evalId: 'eval-x',
      originTriggerId: 'trig-x',
      mandateVia: 'addressed',
      mandateMeta: null,
    });

    for (let i = 0; i < 3; i += 1) {
      if (i > 0) {
        await store.createAssignment(ticket.id);
      }
      await dispatcher.deliverDue();
    }

    expect(store.ticketStage(ticket.id)).toBe('blocked');
  });
});
