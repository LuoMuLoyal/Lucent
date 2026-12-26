import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { PrismaProductEventLog } from './product-event.js';

describe('PrismaProductEventLog', () => {
  let store: PrismaProductEventLog;
  let createAndCount: ReturnType<typeof vi.fn>;
  let query: ReturnType<typeof vi.fn>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    createAndCount = vi.fn().mockResolvedValue(1);
    query = vi
      .fn()
      .mockResolvedValue([
        { day: '2026-08-14', name: 'review_opened', count: 2 },
      ]);
    const raw = {
      sql: vi.fn().mockReturnValue({
        returnsRow: vi.fn().mockReturnValue({
          build: vi.fn().mockReturnValue({}),
        }),
      }),
    };
    prisma = {
      orm: {
        UserProductEventLog: { createAndCount },
      },
      db: { raw, query },
    } as unknown as DeepMocked<PrismaService>;
    store = new PrismaProductEventLog(prisma);
  });

  it('skips duplicate client event ids on insert', async () => {
    const recorded = await store.insertBatch([
      {
        userId: 'user-1',
        clientEventId: 'client-1',
        name: 'review_opened',
        surface: 'review',
        result: 'success',
        eventStatus: null,
        suggestionRuleCode: null,
        appVersion: '1.2.0',
        platform: 'ios',
        occurredAt: new Date('2026-08-14T02:00:00.000Z'),
      },
    ]);

    expect(recorded).toBe(1);
    expect(createAndCount).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          userId: 'user-1',
          clientEventId: 'client-1',
          name: 'review_opened',
        }),
      ],
      {
        onConflict: 'skip',
        conflictOn: ['userId', 'clientEventId'],
      },
    );
  });

  it('returns an empty insert without writing', async () => {
    await expect(store.insertBatch([])).resolves.toBe(0);
    expect(createAndCount).not.toHaveBeenCalled();
  });

  it('aggregates funnel rows through the raw SQL lane', async () => {
    const rows = await store.aggregateByDay({
      start: new Date('2026-08-01T00:00:00.000Z'),
      end: new Date('2026-08-15T00:00:00.000Z'),
    });

    expect(query).toHaveBeenCalled();
    expect(rows).toEqual([
      { day: '2026-08-14', name: 'review_opened', count: 2 },
    ]);
  });

  it('describes Prisma 8 SQLSTATE failures without leaking driver text', () => {
    expect(
      store.describeFailure(
        Object.assign(new Error('duplicate key'), { sqlState: '23505' }),
      ),
    ).toBe('prisma 23505');
  });
});
