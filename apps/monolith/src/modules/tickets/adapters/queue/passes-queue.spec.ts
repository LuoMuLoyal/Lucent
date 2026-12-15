import { describe, expect, it, vi } from 'vitest';

import type { BullmqQueueFactory } from '../../../../common/queue/queue.factory.js';
import type { TicketPasses } from '../../application/services/passes.js';
import { TICKET_PASSES_EVERY_MS, TicketPassesQueue } from './passes-queue.js';

interface CapturedQueue {
  name: string;
  upsertJobScheduler: ReturnType<typeof vi.fn>;
}

function buildFactory(options: { available: boolean; consumes?: boolean }): {
  factory: BullmqQueueFactory;
  captured: CapturedQueue[];
} {
  const consumes = options.consumes ?? true;
  const captured: CapturedQueue[] = [];

  if (!options.available) {
    return {
      factory: {
        isAvailable: false,
        consumes,
        createQueue: () => ({ queue: null, worker: null }),
      } as unknown as BullmqQueueFactory,
      captured,
    };
  }

  const createQueue = (createOptions: { name: string }) => {
    const queue: CapturedQueue = {
      name: createOptions.name,
      upsertJobScheduler: vi.fn().mockResolvedValue(undefined),
    };
    captured.push(queue);
    return { queue: queue as unknown, worker: { on: vi.fn(), close: vi.fn() } };
  };

  return {
    factory: {
      isAvailable: true,
      consumes,
      createQueue,
    } as unknown as BullmqQueueFactory,
    captured,
  };
}

function buildPasses(): TicketPasses {
  return {
    request: vi.fn(),
    pump: vi.fn().mockResolvedValue(undefined),
  } as unknown as TicketPasses;
}

describe('TicketPassesQueue', () => {
  it('registers an every-2s scheduler when Redis is available and the role consumes', async () => {
    const { factory, captured } = buildFactory({ available: true });
    const queue = new TicketPassesQueue(factory, buildPasses());

    await queue.registerSchedule();

    expect(captured).toHaveLength(1);
    expect(captured[0]!.name).toBe('lucent-ticket-passes');
    expect(captured[0]!.upsertJobScheduler).toHaveBeenCalledWith(
      'ticket-passes',
      { every: TICKET_PASSES_EVERY_MS },
      expect.objectContaining({ name: 'ticket-passes' }),
    );
  });

  it('skips when Redis is not configured', async () => {
    const { factory, captured } = buildFactory({ available: false });
    const queue = new TicketPassesQueue(factory, buildPasses());

    await queue.registerSchedule();

    expect(captured).toHaveLength(0);
  });

  it('skips when the process does not consume queues', async () => {
    const { factory, captured } = buildFactory({
      available: true,
      consumes: false,
    });
    const queue = new TicketPassesQueue(factory, buildPasses());

    await queue.registerSchedule();

    expect(captured).toHaveLength(0);
  });
});
