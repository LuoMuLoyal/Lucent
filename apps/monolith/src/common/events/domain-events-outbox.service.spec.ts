import type { DomainEventFanOutService } from './domain-events-fanout.service.js';
import {
  DomainEventOutboxService,
  OUTBOX_BATCH_SIZE,
} from './domain-events-outbox.service.js';
import { runInTransaction } from './transaction-scope.js';
import type { PrismaService } from '../../prisma/index.js';
import {
  OUTBOX_MAX_ATTEMPTS,
  OUTBOX_POLL_INTERVAL_MS,
} from './outbox-tunings.js';

/** Synthetic row shape returned by the claim query. */
function makeRow(overrides: Record<string, unknown>) {
  return {
    id: 'evt-1',
    eventName: 'user_registered',
    payloadVersion: 1,
    payload: { userId: 'u1' },
    occurredAt: new Date('2026-10-21T00:00:00Z'),
    attempts: 0,
    dispatchedAt: null,
    ...overrides,
  };
}

/** Unique race shaped the way Prisma 8 raises PostgreSQL's 23505. */
function uniqueViolation(target: string): Error {
  const error = new Error(`Unique constraint failed on ${target}`);
  Object.assign(error, { sqlState: '23505' });
  return error;
}

function buildEvents() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    forUpdate: vi.fn(),
    first: vi.fn(),
    create: vi.fn(),
    updateAndCount: vi.fn().mockResolvedValue(1),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.forUpdate.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.create.mockResolvedValue({ id: 'evt-1' });
  return collection;
}

describe('DomainEventOutboxService', () => {
  let prisma: {
    db: { transaction: vi.Mock };
    orm: { DomainEvent: ReturnType<typeof buildEvents> };
  };
  let events: ReturnType<typeof buildEvents>;
  let fanOut: { fanOut: vi.Mock };
  let service: DomainEventOutboxService;

  const makeTx = (claims: unknown[]) => {
    const pending = [...claims];
    const domainEvent = buildEvents();
    domainEvent.first.mockImplementation(() =>
      Promise.resolve(pending.shift() ?? null),
    );
    return { domainEvent, orm: { public: { DomainEvent: domainEvent } } };
  };

  beforeEach(() => {
    fanOut = {
      fanOut: vi.fn().mockResolvedValue({ kind: 'delivered', jobs: 1 }),
    };
    events = buildEvents();
    prisma = {
      db: { transaction: vi.fn() },
      orm: { DomainEvent: events },
    };
    service = new DomainEventOutboxService(
      prisma as unknown as PrismaService,
      fanOut as unknown as DomainEventFanOutService,
    );
  });

  const useTx = (tx: unknown): void => {
    prisma.db.transaction.mockImplementation(
      (fn: (t: unknown) => Promise<unknown>) => fn(tx),
    );
  };

  describe('append', () => {
    it('joins the ambient transaction when one is active', async () => {
      const txEvents = buildEvents();
      txEvents.create.mockResolvedValue({ id: 'row-1' });
      const tx = {
        orm: { public: { DomainEvent: txEvents } },
      };
      const id = await runInTransaction(tx as never, () =>
        service.append({
          context: 'auth',
          aggregateType: 'account',
          aggregateId: 'user-1',
          eventName: 'user_registered',
          payload: { userId: 'user-1' },
        }),
      );
      expect(id).toBe('row-1');
      const call = txEvents.create.mock.calls[0]?.[0] as Record<
        string,
        unknown
      >;
      expect(call['context']).toBe('auth');
      expect(call['eventName']).toBe('user_registered');
      expect(call['payloadVersion']).toBe(1);
    });

    it('serialises metadata explicitly as JSON', async () => {
      const metadata = { source: 'test' };
      await service.append({
        context: 'auth',
        aggregateType: 'account',
        aggregateId: 'user-1',
        eventName: 'user_registered',
        payload: { userId: 'user-1' },
        metadata,
      });
      expect(events.create.mock.calls[0]?.[0]).toMatchObject({
        metadata,
      });
    });

    it('writes dedupeKey with the row when supplied', async () => {
      await service.append({
        context: 'record',
        aggregateType: 'daily-record',
        aggregateId: 'rec-1',
        eventName: 'daily-record.changed',
        payload: { userId: 'u1' },
        dedupeKey: 'daily-record.changed:u1:2026-10-24:rec-1',
      });
      expect(events.create.mock.calls[0]?.[0]).toMatchObject({
        dedupeKey: 'daily-record.changed:u1:2026-10-24:rec-1',
      });
    });

    it('returns the existing row id and writes nothing on a duplicate dedupeKey', async () => {
      events.first.mockResolvedValue({ id: 'row-existing' });
      const id = await service.append({
        context: 'record',
        aggregateType: 'daily-record',
        aggregateId: 'rec-1',
        eventName: 'daily-record.changed',
        payload: { userId: 'u1' },
        dedupeKey: 'daily-record.changed:u1:2026-10-24:rec-1',
      });
      expect(id).toBe('row-existing');
      expect(events.create).not.toHaveBeenCalled();
    });

    it('falls back to the winner row when a concurrent append loses the unique race', async () => {
      events.create.mockRejectedValue(
        uniqueViolation('domain_events_dedupe_key_key'),
      );
      events.first
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'row-racer' });
      const id = await service.append({
        context: 'record',
        aggregateType: 'daily-record',
        aggregateId: 'rec-1',
        eventName: 'daily-record.changed',
        payload: { userId: 'u1' },
        dedupeKey: 'daily-record.changed:u1:2026-10-24:rec-1',
      });
      expect(id).toBe('row-racer');
    });

    it('rethrows non-unique errors from the insert', async () => {
      events.create.mockRejectedValue(new Error('connection lost'));
      await expect(
        service.append({
          context: 'record',
          aggregateType: 'daily-record',
          aggregateId: 'rec-1',
          eventName: 'daily-record.changed',
          payload: { userId: 'u1' },
          dedupeKey: 'daily-record.changed:u1:2026-10-24:rec-1',
        }),
      ).rejects.toThrow('connection lost');
    });
  });

  describe('publishPending', () => {
    it('emits and marks delivered when emitAsync resolves', async () => {
      const tx = makeTx([makeRow({})]);
      useTx(tx);
      const outcome = await service.publishPending();
      expect(outcome).toEqual({ delivered: 1, failed: 0, parked: 0 });
      const claimed: { id: string; eventName: string; payload: unknown } =
        fanOut.fanOut.mock.calls[0]?.[0] as {
          id: string;
          eventName: string;
          payload: unknown;
        };
      expect(claimed.id).toBe('evt-1');
      expect(claimed.eventName).toBe('user_registered');
      expect(claimed.payload).toEqual({ userId: 'u1' });
    });

    it('stamps dispatchedAt inside the claim transaction and publishedAt after commit', async () => {
      const tx = makeTx([makeRow({})]);
      useTx(tx);
      await service.publishPending();

      // Claim used only its own connection.
      expect(tx.domainEvent.where).toHaveBeenCalledWith({ id: 'evt-1' });
      const lease = tx.domainEvent.updateAndCount.mock.calls[0]?.[0] as {
        dispatchedAt: unknown;
      };
      expect(lease.dispatchedAt).toBeInstanceOf(Date);

      // Settlement leaves the transaction.
      expect(events.where).toHaveBeenCalledWith({ id: 'evt-1' });
      const settle = events.updateAndCount.mock.calls[0]?.[0] as {
        publishedAt: unknown;
      };
      expect(settle.publishedAt).toBeInstanceOf(Date);
    });

    it('fans out outside the claim transaction', async () => {
      // The fan-out enqueues Redis jobs; it must not run while a Postgres
      // connection is leased (see prisma-transaction.runner.ts).
      const tx = makeTx([makeRow({})]);
      useTx(tx);
      let transactionOpen = false;
      prisma.db.transaction.mockImplementation(
        (fn: (t: unknown) => Promise<unknown>) => {
          transactionOpen = true;
          return fn(tx).finally(() => {
            transactionOpen = false;
          });
        },
      );
      fanOut.fanOut.mockImplementation(() => {
        expect(transactionOpen).toBe(false);
        return Promise.resolve({ kind: 'delivered', jobs: 1 });
      });

      await service.publishPending();
      expect(fanOut.fanOut).toHaveBeenCalled();
    });

    it('settles an already-dispatched row without fanning it out again', async () => {
      const tx = makeTx([
        makeRow({ dispatchedAt: new Date('2026-10-21T00:00:05Z') }),
      ]);
      useTx(tx);
      const outcome = await service.publishPending();
      expect(outcome).toEqual({ delivered: 1, failed: 0, parked: 0 });
      expect(fanOut.fanOut).not.toHaveBeenCalled();
      // No re-stamping of dispatchedAt, only settlement.
      expect(tx.domainEvent.updateAndCount).not.toHaveBeenCalled();
      const settle = events.updateAndCount.mock.calls[0]?.[0] as {
        publishedAt: unknown;
      };
      expect(settle.publishedAt).toBeInstanceOf(Date);
    });

    it('records a failure and increments attempts when fan-out fails', async () => {
      fanOut.fanOut.mockResolvedValue({
        kind: 'failed',
        error: new Error('subscriber boom'),
      });
      const tx = makeTx([makeRow({ id: 'evt-2', attempts: 0 })]);
      useTx(tx);
      const outcome = await service.publishPending();
      expect(outcome).toEqual({ delivered: 0, failed: 1, parked: 0 });
      expect(events.where).toHaveBeenLastCalledWith({ id: 'evt-2' });
      const fail = events.updateAndCount.mock.calls[0]?.[0] as (
        row: { attempts: number },
        helpers: { fns: { raw: vi.Mock } },
      ) => { attempts: unknown; lastError: string };
      const raw = vi.fn(() => ({
        returns: vi.fn(() => ({ increment: true })),
      }));
      const data = fail({ attempts: 0 }, { fns: { raw } });
      expect(raw).toHaveBeenCalled();
      expect(data.attempts).toEqual({ increment: true });
      expect(data.lastError).toContain('subscriber boom');
    });

    it('records a failure when the fan-out service throws', async () => {
      fanOut.fanOut.mockRejectedValue(new Error('redis down'));
      const tx = makeTx([makeRow({ id: 'evt-3', attempts: 0 })]);
      useTx(tx);
      const outcome = await service.publishPending();
      expect(outcome).toEqual({ delivered: 0, failed: 1, parked: 0 });
      const fail = events.updateAndCount.mock.calls[0]?.[0] as (
        row: { attempts: number },
        helpers: { fns: { raw: vi.Mock } },
      ) => { lastError: string };
      const data = fail(
        { attempts: 0 },
        {
          fns: {
            raw: vi.fn(() => ({ returns: vi.fn(() => ({ increment: true })) })),
          },
        },
      );
      expect(data.lastError).toContain('redis down');
    });

    it('settles a row with no subscribers', async () => {
      fanOut.fanOut.mockResolvedValue({ kind: 'no-subscribers' });
      const tx = makeTx([makeRow({})]);
      useTx(tx);
      const outcome = await service.publishPending();
      expect(outcome).toEqual({ delivered: 1, failed: 0, parked: 0 });
      expect(events.updateAndCount).toHaveBeenCalled();
    });

    it('returns no-op when nothing is claimable', async () => {
      const tx = makeTx([]);
      useTx(tx);
      const outcome = await service.publishPending();
      expect(outcome).toEqual({ delivered: 0, failed: 0, parked: 0 });
      expect(tx.domainEvent.updateAndCount).not.toHaveBeenCalled();
      expect(events.updateAndCount).not.toHaveBeenCalled();
    });

    it('stops iterating after the batch cap', async () => {
      const rows = Array.from({ length: OUTBOX_BATCH_SIZE + 10 }, (_, i) =>
        makeRow({ id: `evt-${i}` }),
      );
      const tx = makeTx(rows);
      useTx(tx);
      const outcome = await service.publishPending();
      expect(outcome.delivered).toBe(OUTBOX_BATCH_SIZE);
    });

    it('parks a row that exhausts its attempt budget', async () => {
      fanOut.fanOut.mockRejectedValue(new Error('redis down'));
      const tx = makeTx([
        makeRow({ id: 'evt-park', attempts: OUTBOX_MAX_ATTEMPTS - 1 }),
      ]);
      useTx(tx);
      const outcome = await service.publishPending();
      expect(outcome).toEqual({ delivered: 0, failed: 0, parked: 1 });
    });
  });

  // ── Non-reentrant polling (D3) ──────────────────────────────────────────
  describe('poll cycle concurrency', () => {
    it('skips a tick while the previous cycle is still running', async () => {
      let release: (() => void) | undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      // First cycle blocks inside the transaction until we release it.
      prisma.db.transaction.mockImplementationOnce(async () => {
        await gate;
        return null;
      });
      useTx(makeTx([]));

      const first = (
        service as unknown as {
          safePublishPending: () => Promise<void>;
        }
      ).safePublishPending();
      const second = (
        service as unknown as {
          safePublishPending: () => Promise<void>;
        }
      ).safePublishPending();

      // Second tick returned immediately instead of opening a second cycle.
      await expect(second).resolves.toBeUndefined();
      expect(prisma.db.transaction).toHaveBeenCalledTimes(1);

      release?.();
      await first;
    });

    it('clears the in-flight flag so the next tick runs', async () => {
      useTx(makeTx([]));
      const fn = (
        service as unknown as {
          safePublishPending: () => Promise<void>;
        }
      ).safePublishPending.bind(service);

      await fn();
      await fn();
      await fn();

      // Every tick after the previous one completed is allowed through.
      expect(prisma.db.transaction).toHaveBeenCalledTimes(3);
    });

    it('releases the in-flight flag when a cycle throws', async () => {
      prisma.db.transaction.mockRejectedValueOnce(new Error('pool exhausted'));
      useTx(makeTx([]));
      const fn = (
        service as unknown as {
          safePublishPending: () => Promise<void>;
        }
      ).safePublishPending.bind(service);

      await fn(); // swallows the error and logs it
      await fn();

      expect(prisma.db.transaction).toHaveBeenCalledTimes(2);
    });
  });

  describe('tunings', () => {
    it('uses bounded retry and fast polling', () => {
      expect(OUTBOX_MAX_ATTEMPTS).toBeGreaterThan(0);
      expect(OUTBOX_BATCH_SIZE).toBeGreaterThan(0);
      expect(OUTBOX_POLL_INTERVAL_MS).toBeGreaterThan(0);
    });
  });
});
