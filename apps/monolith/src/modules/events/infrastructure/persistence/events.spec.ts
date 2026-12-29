import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import {
  EventKind,
  EventOutcome,
  EventStatus,
} from '../../../../common/contracts/prisma.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import { PrismaEvents } from './events.js';

const USER_ID = 'user-1';
const EVENT_ID = 'event-1';

async function collectResult<T>(
  result: ResultAsync<T, DomainFailure>,
): Promise<{ ok: true; value: T } | { ok: false; error: DomainFailure }> {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    with: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    select: vi.fn(),
    limit: vi.fn(),
    cursor: vi.fn(),
    forNoKeyUpdate: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    aggregate: vi.fn(),
    create: vi.fn(),
    createAll: vi.fn(),
    updateAndCount: vi.fn(),
    upsert: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.with.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.cursor.mockReturnValue(collection);
  collection.forNoKeyUpdate.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.aggregate.mockResolvedValue({ n: 0 });
  collection.create.mockResolvedValue({ id: EVENT_ID });
  collection.createAll.mockResolvedValue([]);
  collection.updateAndCount.mockResolvedValue(0);
  collection.upsert.mockResolvedValue(null);
  return collection;
}

function eventRow(id: string) {
  return {
    id,
    userId: USER_ID,
    title: '头痛观察',
    kind: EventKind.symptom,
    status: EventStatus.active,
    startedAt: new Date('2026-08-01T08:00:00.000Z'),
    endedAt: null,
    outcome: null,
    reasonRecordId: null,
    deletedAt: null,
    medicines: [{ currentMedicineId: 'med-1' }],
  };
}

describe('PrismaEvents', () => {
  let repository: PrismaEvents;
  let events: ReturnType<typeof buildCollection>;
  let checkIns: ReturnType<typeof buildCollection>;
  let medicines: ReturnType<typeof buildCollection>;
  let records: ReturnType<typeof buildCollection>;
  let users: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    events = buildCollection();
    checkIns = buildCollection();
    medicines = buildCollection();
    records = buildCollection();
    users = buildCollection();
    prisma = {
      orm: {
        Event: events,
        EventCheckIn: checkIns,
        UserCurrentMedicine: medicines,
        UserRecord: records,
        User: users,
      },
      db: {
        transaction: vi.fn(),
      },
    } as unknown as DeepMocked<PrismaService>;
    repository = new PrismaEvents(prisma);
  });

  it('queries the targeted most-recent-ended event', async () => {
    await repository.findMostRecentEndedByUserId(USER_ID);

    expect(events.where).toHaveBeenCalledWith({
      userId: USER_ID,
      status: EventStatus.ended,
      deletedAt: null,
    });
    expect(events.orderBy).toHaveBeenCalled();
  });

  it('lists check-ins ordered by date for an owned event', async () => {
    await repository.findCheckIns(USER_ID, EVENT_ID);

    expect(checkIns.where).toHaveBeenCalledWith({ eventId: EVENT_ID });
    expect(checkIns.orderBy).toHaveBeenCalled();
  });

  it('only returns current medicines owned by the user', async () => {
    await repository.findOwnedCurrentMedicineIds(USER_ID, ['medicine-1']);

    expect(medicines.where).toHaveBeenCalledWith({
      userId: USER_ID,
      isCurrent: true,
    });
  });

  it('rechecks the locked event status before ending it', async () => {
    const txEvents = buildCollection();
    txEvents.first.mockResolvedValue({
      id: EVENT_ID,
      status: EventStatus.ended,
    });
    prisma.db.transaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          orm: { public: { Event: txEvents } },
        }),
    );

    const result = await collectResult(
      repository.update(USER_ID, EVENT_ID, {
        status: EventStatus.ended,
        endedAt: new Date('2026-07-21T00:30:00.000Z'),
        outcome: EventOutcome.improved,
      }),
    );

    expect(result).toEqual({ ok: true, value: null });
    expect(txEvents.forNoKeyUpdate).toHaveBeenCalled();
    expect(txEvents.updateAndCount).not.toHaveBeenCalled();
  });

  it('rechecks the locked event status before writing a check-in', async () => {
    const txEvents = buildCollection();
    const txCheckIns = buildCollection();
    txEvents.first.mockResolvedValue({
      id: EVENT_ID,
      status: EventStatus.ended,
    });
    prisma.db.transaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          orm: { public: { Event: txEvents, EventCheckIn: txCheckIns } },
        }),
    );

    const result = await collectResult(
      repository.upsertCheckIn(
        USER_ID,
        EVENT_ID,
        '2026-07-20',
        EventOutcome.improved,
      ),
    );

    expect(result).toEqual({ ok: true, value: null });
    expect(txEvents.forNoKeyUpdate).toHaveBeenCalled();
    expect(txCheckIns.upsert).not.toHaveBeenCalled();
  });

  it('maps a unique constraint race during create to RESOURCE_CONFLICT', async () => {
    prisma.db.transaction.mockRejectedValue(
      Object.assign(new Error('unique'), { sqlState: '23505' }),
    );

    const result = await collectResult(
      repository.create({
        userId: USER_ID,
        title: '头痛',
        kind: EventKind.symptom,
        status: EventStatus.active,
        startedAt: new Date('2026-08-01T08:00:00.000Z'),
        reasonRecordId: null,
        currentMedicineIds: [],
      }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'conflict', code: 'RESOURCE_CONFLICT' },
    });
  });

  it('rethrows an unknown create error', async () => {
    prisma.db.transaction.mockRejectedValue(new Error('connection lost'));

    await expect(
      repository.create({
        userId: USER_ID,
        title: '头痛',
        kind: EventKind.symptom,
        status: EventStatus.active,
        startedAt: new Date('2026-08-01T08:00:00.000Z'),
        reasonRecordId: null,
        currentMedicineIds: [],
      }),
    ).rejects.toThrow('connection lost');
  });

  it('maps a missing update target to RESOURCE_NOT_FOUND', async () => {
    prisma.db.transaction.mockRejectedValue(
      Object.assign(new Error('missing'), {
        code: 'ORM.MUTATION_ROW_MISSING',
      }),
    );

    const result = await collectResult(
      repository.update(USER_ID, EVENT_ID, {
        status: EventStatus.ended,
        endedAt: new Date('2026-07-21T00:30:00.000Z'),
        outcome: EventOutcome.improved,
      }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
    });
  });

  it('pages events with a status filter and an exclusive cursor bound', async () => {
    const cursorStartedAt = new Date('2026-08-10T08:00:00.000Z');

    const result = await repository.findPageByUserId(USER_ID, {
      status: EventStatus.ended,
      cursor: { startedAt: cursorStartedAt, id: 'evt-x' },
      limit: 20,
    });

    expect(events.where).toHaveBeenCalledWith({
      userId: USER_ID,
      deletedAt: null,
    });
    expect(events.with).toHaveBeenCalled();
    expect(events.limit).toHaveBeenCalledWith(21);
    expect(events.aggregate).toHaveBeenCalled();
    expect(result).toEqual({ items: [], hasMore: false, total: 0 });
  });

  it('pages events without status or cursor filters', async () => {
    await repository.findPageByUserId(USER_ID, {
      status: null,
      cursor: null,
      limit: 10,
    });

    expect(events.where).toHaveBeenCalledWith({
      userId: USER_ID,
      deletedAt: null,
    });
    expect(events.limit).toHaveBeenCalledWith(11);
  });

  it('drops the probe row and reports hasMore when rows exceed the page', async () => {
    events.all.mockResolvedValue([
      eventRow('evt-2'),
      eventRow('evt-1'),
      eventRow('evt-0'),
    ]);
    events.aggregate.mockResolvedValue({ n: 9 });

    const result = await repository.findPageByUserId(USER_ID, {
      status: null,
      cursor: null,
      limit: 2,
    });

    expect(result.hasMore).toBe(true);
    expect(result.total).toBe(9);
    expect(result.items.map((item) => item.id)).toEqual(['evt-2', 'evt-1']);
    expect(result.items[0]?.currentMedicineIds).toEqual(['med-1']);
  });
});
