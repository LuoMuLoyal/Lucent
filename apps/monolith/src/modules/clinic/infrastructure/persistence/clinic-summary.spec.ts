import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import {
  PrismaClinicSummaryShares,
  PrismaClinicSummarySources,
} from './clinic-summary.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    orderBy: vi.fn(),
    select: vi.fn(),
    first: vi.fn(),
    firstOrThrow: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    updateAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.firstOrThrow.mockResolvedValue({ nickname: 'Ada' });
  collection.all.mockResolvedValue([]);
  collection.create.mockResolvedValue(shareRow());
  collection.updateAndCount.mockResolvedValue(1);
  return collection;
}

function shareRow() {
  return {
    id: 'share-1',
    userId: 'user-1',
    tokenHash: 'hash',
    eventId: null,
    dateFrom: '2026-08-01',
    dateTo: '2026-08-07',
    selectedFields: ['water', null],
    expiresAt: new Date('2026-08-14T00:00:00.000Z'),
    revokedAt: null,
    firstAccessedAt: null,
    lastAccessedAt: null,
    accessCount: 0,
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
  };
}

describe('PrismaClinicSummaryShares', () => {
  let shares: ReturnType<typeof buildCollection>;
  let users: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;
  let store: PrismaClinicSummaryShares;
  let sources: PrismaClinicSummarySources;

  beforeEach(() => {
    shares = buildCollection();
    users = buildCollection();
    prisma = {
      orm: {
        UserClinicSummaryShare: shares,
        User: users,
      },
    } as unknown as DeepMocked<PrismaService>;
    store = new PrismaClinicSummaryShares(prisma);
    sources = new PrismaClinicSummarySources(prisma);
  });

  it('converts date-only share columns to Date', async () => {
    shares.first.mockResolvedValue(shareRow());

    const row = await store.findByTokenHash('hash');

    expect(row?.dateFrom).toEqual(new Date('2026-08-01T00:00:00.000Z'));
    expect(row?.dateTo).toEqual(new Date('2026-08-07T00:00:00.000Z'));
    expect(row?.selectedFields).toEqual(['water']);
  });

  it('writes date-only strings on create', async () => {
    await store.create({
      userId: 'user-1',
      tokenHash: 'hash',
      expiresAt: new Date('2026-08-14T00:00:00.000Z'),
      eventId: null,
      dateFrom: new Date('2026-08-01T00:00:00.000Z'),
      dateTo: new Date('2026-08-07T00:00:00.000Z'),
      selectedFields: ['water'],
    });

    expect(shares.create).toHaveBeenCalledWith(
      expect.objectContaining({
        dateFrom: '2026-08-01',
        dateTo: '2026-08-07',
        selectedFields: ['water'],
      }),
    );
  });

  it('returns the pre-increment row after a guarded access write', async () => {
    shares.first.mockResolvedValue(shareRow());

    const row = await store.recordAccess(
      'share-1',
      new Date('2026-08-02T00:00:00.000Z'),
    );

    expect(shares.updateAndCount).toHaveBeenCalled();
    expect(row?.accessCount).toBe(0);
  });

  it('reads the live user nickname', async () => {
    await expect(sources.findDisplayName('user-1')).resolves.toBe('Ada');
    expect(users.where).toHaveBeenCalledWith({
      id: 'user-1',
      deletedAt: null,
    });
  });
});
