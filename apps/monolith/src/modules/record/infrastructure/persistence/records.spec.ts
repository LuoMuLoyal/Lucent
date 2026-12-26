import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { PrismaRecords } from './records.js';

function recordRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'rec-1',
    userId: 'user-1',
    eventId: null,
    kind: 'water',
    occurredAt: '2026-07-10',
    occurredTime: '08:00',
    title: null,
    value: '250',
    unit: 'ml',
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
    ...overrides,
  };
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    select: vi.fn(),
    offset: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    createAll: vi.fn(),
    updateFirst: vi.fn(),
    updateAndCount: vi.fn(),
    deleteAndCount: vi.fn(),
    aggregate: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.offset.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.aggregate.mockResolvedValue({ n: 0 });
  collection.updateAndCount.mockResolvedValue(0);
  collection.deleteAndCount.mockResolvedValue(0);
  return collection;
}

describe('PrismaRecords', () => {
  let repository: PrismaRecords;
  let records: ReturnType<typeof buildCollection>;
  let attachments: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    records = buildCollection();
    attachments = buildCollection();
    prisma = {
      orm: {
        UserRecord: records,
        UserRecordAttachment: attachments,
      },
      db: {
        transaction: vi.fn(),
      },
    } as unknown as DeepMocked<PrismaService>;
    repository = new PrismaRecords(prisma);
  });

  it('lists a page of live rows for the user and day', async () => {
    records.all.mockResolvedValue([recordRow()]);
    records.aggregate.mockResolvedValue({ n: 1 });

    const result = await repository.listPage(
      { userId: 'user-1', occurredAt: new Date('2026-07-10T00:00:00.000Z') },
      { page: 2, pageSize: 20 },
    );

    expect(records.where).toHaveBeenCalledWith({
      userId: 'user-1',
      occurredAt: '2026-07-10',
      deletedAt: null,
    });
    expect(records.offset).toHaveBeenCalledWith(20);
    expect(records.limit).toHaveBeenCalledWith(20);
    expect(result.total).toBe(1);
    expect(result.items[0]?.occurredAt).toEqual(
      new Date('2026-07-10T00:00:00.000Z'),
    );
  });

  it('adds a kind filter when listing a page', async () => {
    await repository.listPage(
      {
        userId: 'user-1',
        occurredAt: new Date('2026-07-10T00:00:00.000Z'),
        kind: 'water',
      },
      { page: 1, pageSize: 10 },
    );

    expect(records.where).toHaveBeenCalledWith({
      userId: 'user-1',
      occurredAt: '2026-07-10',
      deletedAt: null,
      kind: 'water',
    });
  });

  it('reads a live row by id', async () => {
    records.first.mockResolvedValue(recordRow());

    const row = await repository.findById('rec-1');

    expect(records.where).toHaveBeenCalledWith({
      id: 'rec-1',
      deletedAt: null,
    });
    expect(row?.id).toBe('rec-1');
  });

  it('creates a row and reads it back with attachments', async () => {
    records.create.mockResolvedValue({ id: 'rec-1' });
    records.first.mockResolvedValue(recordRow());

    const row = await repository.insert({
      userId: 'user-1',
      kind: 'water',
      occurredAt: new Date('2026-07-10T00:00:00.000Z'),
      value: '250',
    });

    expect(records.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        kind: 'water',
        occurredAt: '2026-07-10',
        value: '250',
      }),
    );
    expect(row.id).toBe('rec-1');
  });

  it('updates a row and reads it back', async () => {
    records.updateFirst.mockResolvedValue(recordRow({ title: 'updated' }));
    records.first.mockResolvedValue(recordRow({ title: 'updated' }));

    const row = await repository.update('rec-1', { title: 'updated' });

    expect(records.where).toHaveBeenCalledWith({ id: 'rec-1' });
    expect(records.updateFirst).toHaveBeenCalledWith({ title: 'updated' });
    expect(row.title).toBe('updated');
  });

  it('replaces attachments by deleting then creating', async () => {
    await repository.replaceAttachments('user-1', 'rec-1', [
      {
        userId: 'user-1',
        recordId: 'rec-1',
        kind: 'image',
        objectKey: 'k',
        bucket: null,
        provider: null,
        fileName: null,
        contentType: null,
        sizeBytes: null,
        width: null,
        height: null,
        publicUrl: null,
      },
    ]);

    expect(attachments.where).toHaveBeenCalledWith({
      userId: 'user-1',
      recordId: 'rec-1',
    });
    expect(attachments.deleteAndCount).toHaveBeenCalled();
    expect(attachments.createAll).toHaveBeenCalledWith([
      expect.objectContaining({ objectKey: 'k', kind: 'image' }),
    ]);
  });

  it('soft-deletes a live row', async () => {
    records.updateAndCount.mockResolvedValue(1);
    const deletedAt = new Date('2026-07-10T12:00:00.000Z');

    await expect(repository.softDelete('rec-1', deletedAt)).resolves.toBe(true);
    expect(records.where).toHaveBeenCalledWith({
      id: 'rec-1',
      deletedAt: null,
    });
    expect(records.updateAndCount).toHaveBeenCalledWith({ deletedAt });
  });

  it('runs the callback inside a Prisma 8 transaction', async () => {
    const txRecords = buildCollection();
    const tx = {
      orm: {
        public: {
          UserRecord: txRecords,
          UserRecordAttachment: attachments,
        },
      },
    };
    prisma.db.transaction.mockImplementation(
      async (fn: (handle: typeof tx) => Promise<unknown>) => fn(tx),
    );
    txRecords.first.mockResolvedValue(recordRow());

    const row = await repository.transaction((scoped) =>
      scoped.findById('rec-1'),
    );

    expect(prisma.db.transaction).toHaveBeenCalled();
    expect(row?.id).toBe('rec-1');
  });
});
