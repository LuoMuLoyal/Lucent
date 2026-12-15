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

function buildEngine(store: MemoryAgentDispatchStore): AgentDispatchEngine {
  return new AgentDispatchEngine(
    store,
    policyReader({ ...DEFAULT_GATE_POLICY, cooldownMs: 0 }),
    new RuleDispatchAssessor(),
  );
}

describe('AssignmentDispatcher', () => {
  it('runs stub Worker for pending Assignment and publishes via Outbox', async () => {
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
    expect(published).toHaveLength(1);
    expect(published[0]).toEqual(
      expect.objectContaining({
        userId: 'user-1',
        ticketId,
        kind: 'ready',
      }),
    );
  });

  it('delivers routed Triggers to a new Assignment without Eval', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store);
    const outbox: TicketOutbox = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
    const dispatcher = new AssignmentDispatcher(
      store,
      new StubWorkerRuntime(),
      outbox,
    );

    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-open',
      threadKey: 'conversation:d2',
      payload: { kind: 'explicit_request' },
    });
    await engine.evaluateDue();
    await dispatcher.deliverDue();
    expect(store.endedAssignmentCount()).toBe(1);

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
    expect(store.assignmentCount()).toBe(2);
    expect(store.endedAssignmentCount()).toBe(2);
    expect(outbox.publish).toHaveBeenCalledTimes(2);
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
    expect(outbox.publish).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'blocked' }),
    );
  });
});
