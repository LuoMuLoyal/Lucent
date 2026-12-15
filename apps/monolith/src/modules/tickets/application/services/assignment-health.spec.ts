import { describe, expect, it, vi } from 'vitest';

import { MemoryAgentDispatchStore } from '../testing/memory-dispatch-store.js';
import { NoopDispatchTelemetry } from '../ports/dispatch-telemetry.js';
import type { TicketOutbox } from '../ports/ticket-outbox.js';
import { ASSIGNMENT_STALE_MS, AssignmentHealth } from './assignment-health.js';

describe('AssignmentHealth', () => {
  it('blocks stale running Assignments without a model', async () => {
    const store = new MemoryAgentDispatchStore();
    const published: unknown[] = [];
    const outbox: TicketOutbox = {
      publish: vi.fn((msg) => {
        published.push(msg);
        return Promise.resolve();
      }),
    };
    const health = new AssignmentHealth(
      store,
      outbox,
      new NoopDispatchTelemetry(),
    );

    const ticket = await store.createTicket({
      userId: 'user-1',
      evalId: 'eval-1',
      originTriggerId: 'trig-1',
      mandateVia: 'addressed',
      mandateMeta: null,
    });
    const pending = await store.findActiveAssignment(ticket.id);
    if (pending == null) {
      throw new TypeError('expected assignment');
    }
    await store.startAssignment(pending.id);
    store.backdateAssignmentStart(
      pending.id,
      new Date(Date.now() - ASSIGNMENT_STALE_MS - 1000),
    );

    const blocked = await health.checkStale();

    expect(blocked).toBe(1);
    expect(store.ticketStage(ticket.id)).toBe('blocked');
    expect(store.endedAssignmentCount()).toBe(1);
    expect(published).toHaveLength(1);
    expect(published[0]).toEqual(
      expect.objectContaining({ kind: 'blocked', ticketId: ticket.id }),
    );
  });
});
