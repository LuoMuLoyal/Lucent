import { describe, expect, it } from 'vitest';

import { MemoryAgentDispatchStore } from '../testing/memory-dispatch-store.js';
import {
  DEFAULT_GATE_POLICY,
  type GatePolicy,
} from '../../domain/policies/gate.js';
import type { DispatchPolicyReader } from '../ports/policy-reader.js';
import { AgentDispatchEngine } from './dispatch-engine.js';
import { RuleDispatchAssessor } from './rule-assessor.js';

function policyReader(
  policy: GatePolicy = DEFAULT_GATE_POLICY,
): DispatchPolicyReader {
  return {
    forUser: () => Promise.resolve(policy),
  };
}

function buildEngine(
  store: MemoryAgentDispatchStore,
  policy: GatePolicy = DEFAULT_GATE_POLICY,
): AgentDispatchEngine {
  return new AgentDispatchEngine(
    store,
    policyReader(policy),
    new RuleDispatchAssessor(),
  );
}

describe('AgentDispatchEngine', () => {
  it('stores a new trigger as queued and dedupes by source event', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store);

    const first = await engine.receive({
      userId: 'user-1',
      source: 'reminder',
      sourceEventId: 'evt-1',
      threadKey: 'reminder:r1',
      payload: { kind: 'observation', reminderId: 'r1' },
    });
    const second = await engine.receive({
      userId: 'user-1',
      source: 'reminder',
      sourceEventId: 'evt-1',
      threadKey: 'reminder:r1',
      payload: { kind: 'observation', reminderId: 'r1' },
    });

    expect(first).toBe('stored');
    expect(second).toBe('duplicate');
    expect(store.queuedCount()).toBe(1);
  });

  it('filters observations when proactive is off (zero model)', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store);

    await engine.receive({
      userId: 'user-1',
      source: 'reminder',
      sourceEventId: 'evt-2',
      threadKey: 'reminder:r2',
      payload: { kind: 'observation' },
    });

    await engine.evaluateDue();

    expect(store.queuedCount()).toBe(0);
    expect(store.filteredCount()).toBe(1);
    expect(store.ticketCount()).toBe(0);
  });

  it('batches queued triggers and accepts an explicit request', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store);

    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-a',
      threadKey: 'conversation:c1',
      payload: { kind: 'explicit_request', text: '帮我看看漏服' },
    });
    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-b',
      threadKey: 'conversation:c1',
      payload: { kind: 'explicit_request', text: '还有昨晚的' },
    });

    await engine.evaluateDue();

    expect(store.queuedCount()).toBe(0);
    expect(store.ticketCount()).toBe(1);
  });

  it('accepts reminder-due observations when proactive is on (rules, no LLM)', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store, {
      ...DEFAULT_GATE_POLICY,
      proactiveEnabled: true,
      cooldownMs: 0,
    });

    await engine.receive({
      userId: 'user-1',
      source: 'reminder',
      sourceEventId: 'evt-3',
      threadKey: 'reminder:r3',
      payload: { kind: 'observation', reminderId: 'r3' },
    });

    await engine.evaluateDue();

    expect(store.queuedCount()).toBe(0);
    expect(store.ticketCount()).toBe(1);
  });

  it('ignores non-reminder observations when proactive is on (rules, no LLM)', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store, {
      ...DEFAULT_GATE_POLICY,
      proactiveEnabled: true,
      cooldownMs: 0,
    });

    await engine.receive({
      userId: 'user-1',
      source: 'record',
      sourceEventId: 'evt-obs',
      threadKey: 'record:day1',
      payload: { kind: 'observation', note: 'generic' },
    });

    await engine.evaluateDue();

    expect(store.queuedCount()).toBe(0);
    expect(store.ticketCount()).toBe(0);
  });

  it('subscribes on accept and routes follow-ups without Eval', async () => {
    const store = new MemoryAgentDispatchStore();
    const engine = buildEngine(store);

    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-open',
      threadKey: 'conversation:c2',
      payload: { kind: 'explicit_request', text: '开始' },
    });
    await engine.evaluateDue();
    expect(store.ticketCount()).toBe(1);
    expect(store.subscriptionCount()).toBe(1);

    const follow = await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-follow',
      threadKey: 'conversation:c2',
      payload: { kind: 'explicit_request', text: '补充一句' },
    });
    await engine.evaluateDue();

    expect(follow).toBe('routed');
    expect(store.routedCount()).toBe(1);
    expect(store.queuedCount()).toBe(0);
    expect(store.ticketCount()).toBe(1);
  });

  it('handback requeues a routed trigger for Eval', async () => {
    const store = new MemoryAgentDispatchStore();
    // cooldown off so the requeued follow-up can accept into a new Ticket
    const engine = buildEngine(store, {
      ...DEFAULT_GATE_POLICY,
      cooldownMs: 0,
    });

    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-open-2',
      threadKey: 'conversation:c3',
      payload: { kind: 'explicit_request' },
    });
    await engine.evaluateDue();
    const ticketId = store.lastTicketId();
    if (ticketId == null) {
      throw new TypeError('expected ticket');
    }

    await engine.receive({
      userId: 'user-1',
      source: 'assistant_chat',
      sourceEventId: 'evt-wrong',
      threadKey: 'conversation:c3',
      payload: { kind: 'explicit_request', text: '无关' },
    });
    const triggerId = store.lastTriggerId();
    if (triggerId == null) {
      throw new TypeError('expected trigger');
    }
    expect(store.routedCount()).toBe(1);

    const result = await engine.handback(ticketId, triggerId, 'unrelated');
    expect(result).toBe('requeued');
    expect(store.queuedCount()).toBe(1);
    expect(store.routedCount()).toBe(0);

    await engine.evaluateDue();
    expect(store.ticketCount()).toBe(2);
  });
});
