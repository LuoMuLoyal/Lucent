import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { PrismaRecordQueries } from './record-queries.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    select: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    aggregate: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.aggregate.mockResolvedValue({ n: 0 });
  return collection;
}

describe('PrismaRecordQueries', () => {
  let queries: PrismaRecordQueries;
  let records: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    records = buildCollection();
    prisma = {
      orm: { UserRecord: records },
    } as unknown as DeepMocked<PrismaService>;
    queries = new PrismaRecordQueries(prisma);
  });

  it('lists facts in range with a live-row filter and a hard cap', async () => {
    await queries.listFactsInRange(
      'user-1',
      new Date('2026-07-01T00:00:00.000Z'),
      new Date('2026-07-07T00:00:00.000Z'),
    );

    expect(records.where).toHaveBeenCalledWith({
      userId: 'user-1',
      deletedAt: null,
    });
    expect(records.where).toHaveBeenCalledWith(expect.any(Function));
    expect(records.limit).toHaveBeenCalledWith(500);
  });

  it('adds a kind filter when kinds are provided', async () => {
    await queries.listFactsInRange(
      'user-1',
      new Date('2026-07-01T00:00:00.000Z'),
      new Date('2026-07-07T00:00:00.000Z'),
      ['water'],
    );

    expect(records.where).toHaveBeenCalledTimes(4);
  });

  it('counts live rows in range', async () => {
    records.aggregate.mockResolvedValue({ n: 4 });

    await expect(
      queries.countFactsInRange(
        'user-1',
        new Date('2026-07-01T00:00:00.000Z'),
        new Date('2026-07-07T00:00:00.000Z'),
      ),
    ).resolves.toBe(4);
  });

  it('returns the latest createdAt in range', async () => {
    const createdAt = new Date('2026-07-05T08:00:00.000Z');
    records.first.mockResolvedValue({ createdAt });

    await expect(
      queries.findLatestCreatedAtInRange(
        'user-1',
        new Date('2026-07-01T00:00:00.000Z'),
        new Date('2026-07-07T00:00:00.000Z'),
      ),
    ).resolves.toEqual(createdAt);
    expect(records.select).toHaveBeenCalledWith('createdAt');
  });

  it('reads one live row with attachments', async () => {
    records.first.mockResolvedValue({
      id: 'rec-1',
      userId: 'user-1',
      eventId: null,
      kind: 'water',
      occurredAt: '2026-07-10',
      occurredTime: null,
      title: null,
      value: null,
      unit: null,
      note: null,
      payload: null,
      source: 'manual',
      mealAnalysisStatus: null,
      mealAnalysisUpdatedAt: null,
      mealAnalysisFailureReason: null,
      mealHeadline: null,
      mealCalorieMin: null,
      mealCalorieMax: null,
      mealCalorieBucket: null,
      mealSourceRevision: 0,
      deletedAt: null,
      createdAt: new Date('2026-07-10T08:00:00.000Z'),
      updatedAt: new Date('2026-07-10T08:00:00.000Z'),
      attachments: [],
    });

    const fact = await queries.findByIdWithAttachments('user-1', 'rec-1');

    expect(records.where).toHaveBeenCalledWith({
      id: 'rec-1',
      userId: 'user-1',
      deletedAt: null,
    });
    expect(fact?.id).toBe('rec-1');
    expect(fact?.occurredAt).toEqual(new Date('2026-07-10T00:00:00.000Z'));
  });
});
