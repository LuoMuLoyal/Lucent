import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import { DomainFailureException } from '../../../../common/result/index.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { DOSE_LOG_SLOT_INDEX, PrismaDoseLogs } from './dose-logs.js';

/**
 * `PrismaDoseLogs` — the persistence adapter behind both the write-side
 * `DoseLogs` port and the cross-context `DoseLogEntryReaderPort`.
 */

function uniqueConflict(constraint?: string): Error & {
  sqlState: '23505';
  constraint?: string;
} {
  return Object.assign(new Error(constraint ?? 'unique'), {
    sqlState: '23505' as const,
    ...(constraint !== undefined ? { constraint } : {}),
  });
}

function prismaError(code: string, target?: readonly string[] | string): Error {
  return Object.assign(new Error('prisma'), {
    code,
    ...(code === 'P2002' ? { sqlState: '23505' } : {}),
    ...(target !== undefined ? { meta: { target } } : {}),
  });
}

const SLOT_INDEX = DOSE_LOG_SLOT_INDEX;

function doseLogRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dose-1',
    userId: 'user-1',
    eventId: null,
    currentMedicineId: null,
    reminderId: null,
    status: 'taken',
    scheduledFor: '2026-07-08',
    scheduledTime: null,
    doseText: null,
    note: null,
    source: 'manual',
    takenAt: null,
    deletedAt: null,
    createdAt: new Date('2026-07-08T01:00:00.000Z'),
    updatedAt: new Date('2026-07-08T01:00:00.000Z'),
    ...overrides,
  };
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    orderBy: vi.fn(),
    select: vi.fn(),
    offset: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    aggregate: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.offset.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  return collection;
}

describe('PrismaDoseLogs', () => {
  let repository: PrismaDoseLogs;
  let doseLogs: ReturnType<typeof buildCollection>;
  let reminders: ReturnType<typeof buildCollection>;
  let medicines: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    doseLogs = buildCollection();
    reminders = buildCollection();
    medicines = buildCollection();
    prisma = {
      orm: {
        UserDoseLog: doseLogs,
        UserReminder: reminders,
        UserCurrentMedicine: medicines,
      },
    } as unknown as DeepMocked<PrismaService>;

    repository = new PrismaDoseLogs(prisma);
  });

  describe('listFactsInRange (reader port)', () => {
    it('filters out soft-deleted rows and bounds the date range inclusively', async () => {
      doseLogs.all.mockResolvedValue([]);
      const from = new Date('2026-07-01T00:00:00.000Z');
      const to = new Date('2026-07-31T00:00:00.000Z');

      await repository.listFactsInRange('user-1', from, to);

      expect(doseLogs.where).toHaveBeenCalledWith({
        userId: 'user-1',
        deletedAt: null,
      });
      expect(doseLogs.where).toHaveBeenCalledWith(expect.any(Function));
    });

    it('orders oldest-first and caps the result set', async () => {
      doseLogs.all.mockResolvedValue([]);

      await repository.listFactsInRange(
        'user-1',
        new Date('2026-07-01T00:00:00.000Z'),
        new Date('2026-07-31T00:00:00.000Z'),
      );

      expect(doseLogs.orderBy).toHaveBeenCalledWith(expect.any(Function));
      expect(doseLogs.limit).toHaveBeenCalledWith(500);
    });

    it('selects only the five fact fields, never the whole row', async () => {
      doseLogs.all.mockResolvedValue([]);

      await repository.listFactsInRange(
        'user-1',
        new Date('2026-07-01T00:00:00.000Z'),
        new Date('2026-07-31T00:00:00.000Z'),
      );

      expect(doseLogs.select).toHaveBeenCalledWith(
        'currentMedicineId',
        'reminderId',
        'status',
        'scheduledTime',
        'scheduledFor',
      );
    });
  });

  describe('countFactsInRange (reader port)', () => {
    it('counts with the same filters as the list, so the two agree', async () => {
      doseLogs.aggregate.mockResolvedValue({ n: 3 });
      const from = new Date('2026-07-01T00:00:00.000Z');
      const to = new Date('2026-07-31T00:00:00.000Z');

      await expect(
        repository.countFactsInRange('user-1', from, to),
      ).resolves.toBe(3);
      expect(doseLogs.where).toHaveBeenCalledWith({
        userId: 'user-1',
        deletedAt: null,
      });
    });
  });

  describe('findLatestScheduledForInRange (reader port)', () => {
    it('takes the newest row in range', async () => {
      doseLogs.first.mockResolvedValue({ scheduledFor: '2026-07-30' });

      await expect(
        repository.findLatestScheduledForInRange(
          'user-1',
          new Date('2026-07-01T00:00:00.000Z'),
          new Date('2026-07-31T00:00:00.000Z'),
        ),
      ).resolves.toEqual(new Date('2026-07-30T00:00:00.000Z'));
      expect(doseLogs.select).toHaveBeenCalledWith('scheduledFor');
      expect(doseLogs.orderBy).toHaveBeenCalledWith(expect.any(Function));
    });

    it('returns null when the range holds no rows', async () => {
      doseLogs.first.mockResolvedValue(null);

      await expect(
        repository.findLatestScheduledForInRange(
          'user-1',
          new Date('2026-07-01T00:00:00.000Z'),
          new Date('2026-07-31T00:00:00.000Z'),
        ),
      ).resolves.toBeNull();
    });
  });

  describe('listByDate', () => {
    it('pages the requested date and reports the unpaged total', async () => {
      doseLogs.all.mockResolvedValue([doseLogRow()]);
      doseLogs.aggregate.mockResolvedValue({ n: 11 });

      const result = await repository.listByDate(
        'user-1',
        new Date('2026-07-08T00:00:00.000Z'),
        { page: 2, pageSize: 10 },
      );

      expect(result.total).toBe(11);
      expect(result.items).toHaveLength(1);
      expect(doseLogs.offset).toHaveBeenCalledWith(10);
      expect(doseLogs.limit).toHaveBeenCalledWith(10);
    });

    it('orders by slot time then newest-first within the slot', async () => {
      doseLogs.all.mockResolvedValue([]);
      doseLogs.aggregate.mockResolvedValue({ n: 0 });

      await repository.listByDate(
        'user-1',
        new Date('2026-07-08T00:00:00.000Z'),
        { page: 1, pageSize: 50 },
      );

      expect(doseLogs.orderBy).toHaveBeenCalledWith(expect.any(Array));
    });
  });

  describe('findBySlot', () => {
    it('matches the slot identity and ignores soft-deleted rows', async () => {
      doseLogs.first.mockResolvedValue(null);
      const scheduledFor = new Date('2026-07-08T00:00:00.000Z');

      await repository.findBySlot('user-1', {
        reminderId: 'reminder-1',
        scheduledFor,
        scheduledTime: '08:30',
      });

      expect(doseLogs.where).toHaveBeenCalledWith({
        userId: 'user-1',
        reminderId: 'reminder-1',
        scheduledFor: '2026-07-08',
        scheduledTime: '08:30',
        deletedAt: null,
      });
    });
  });

  describe('findOwned', () => {
    it('scopes the lookup by owner, so a foreign id is indistinguishable from a missing one', async () => {
      doseLogs.first.mockResolvedValue(null);

      await expect(
        repository.findOwned('user-1', 'dose-9'),
      ).resolves.toBeNull();
      expect(doseLogs.where).toHaveBeenCalledWith({
        id: 'dose-9',
        userId: 'user-1',
        deletedAt: null,
      });
      expect(doseLogs.select).toHaveBeenCalledWith('userId', 'scheduledFor');
    });
  });

  describe('create', () => {
    it('persists every supplied field and maps the row back', async () => {
      doseLogs.create.mockResolvedValue(doseLogRow({ scheduledTime: '08:30' }));

      const record = await repository.create({
        userId: 'user-1',
        eventId: null,
        currentMedicineId: 'medicine-1',
        reminderId: 'reminder-1',
        status: 'taken',
        scheduledFor: new Date('2026-07-08T00:00:00.000Z'),
        scheduledTime: '08:30',
        takenAt: new Date('2026-07-08T02:00:00.000Z'),
        doseText: null,
        note: null,
      });

      expect(record.id).toBe('dose-1');
      expect(doseLogs.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          currentMedicineId: 'medicine-1',
          reminderId: 'reminder-1',
          scheduledTime: '08:30',
          scheduledFor: '2026-07-08',
        }),
      );
    });

    it('maps a unique-constraint violation to RESOURCE_CONFLICT', async () => {
      doseLogs.create.mockRejectedValue(uniqueConflict());

      await expect(
        repository.create({
          userId: 'user-1',
          eventId: null,
          currentMedicineId: null,
          reminderId: 'reminder-1',
          status: 'taken',
          scheduledFor: new Date('2026-07-08T00:00:00.000Z'),
          scheduledTime: '08:30',
          takenAt: null,
          doseText: null,
          note: null,
        }),
      ).rejects.toMatchObject({
        failure: { kind: 'conflict', code: 'RESOURCE_CONFLICT' },
      });
    });

    it('still maps a Prisma 7 unique-constraint violation during dual-run', async () => {
      doseLogs.create.mockRejectedValue(prismaError('P2002'));

      await expect(
        repository.create({
          userId: 'user-1',
          eventId: null,
          currentMedicineId: null,
          reminderId: 'reminder-1',
          status: 'taken',
          scheduledFor: new Date('2026-07-08T00:00:00.000Z'),
          scheduledTime: '08:30',
          takenAt: null,
          doseText: null,
          note: null,
        }),
      ).rejects.toMatchObject({
        failure: { kind: 'conflict', code: 'RESOURCE_CONFLICT' },
      });
    });

    it('maps a missing required row to RESOURCE_NOT_FOUND', async () => {
      doseLogs.create.mockRejectedValue(
        Object.assign(new Error('missing'), {
          code: 'ORM.MUTATION_ROW_MISSING',
        }),
      );

      await expect(
        repository.create({
          userId: 'user-1',
          eventId: null,
          currentMedicineId: null,
          reminderId: null,
          status: 'taken',
          scheduledFor: new Date('2026-07-08T00:00:00.000Z'),
          scheduledTime: null,
          takenAt: null,
          doseText: null,
          note: null,
        }),
      ).rejects.toMatchObject({
        failure: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
      });
    });

    it('rethrows unknown database errors instead of folding them into a domain failure', async () => {
      const original = new Error('connection lost');
      doseLogs.create.mockRejectedValue(original);

      await expect(
        repository.create({
          userId: 'user-1',
          eventId: null,
          currentMedicineId: null,
          reminderId: null,
          status: 'taken',
          scheduledFor: new Date('2026-07-08T00:00:00.000Z'),
          scheduledTime: null,
          takenAt: null,
          doseText: null,
          note: null,
        }),
      ).rejects.toBe(original);
    });
  });

  describe('createOrUpdateOnSlot', () => {
    const input = {
      userId: 'user-1',
      eventId: null,
      currentMedicineId: 'medicine-1',
      reminderId: 'reminder-1',
      status: 'taken' as const,
      scheduledFor: new Date('2026-07-08T00:00:00.000Z'),
      scheduledTime: '08:30',
      takenAt: null,
      doseText: null,
      note: null,
    };

    it('returns the inserted row when the slot is free', async () => {
      doseLogs.create.mockResolvedValue(doseLogRow());

      const result = await repository.createOrUpdateOnSlot(input, {
        status: 'skipped',
      });

      expect(result.id).toBe('dose-1');
      expect(doseLogs.first).not.toHaveBeenCalled();
      expect(doseLogs.updateFirst).not.toHaveBeenCalled();
    });

    it('updates the winner when another write took the slot first', async () => {
      doseLogs.create.mockRejectedValue(uniqueConflict(SLOT_INDEX));
      doseLogs.first.mockResolvedValue(doseLogRow());
      doseLogs.updateFirst.mockResolvedValue(doseLogRow({ status: 'skipped' }));

      const result = await repository.createOrUpdateOnSlot(input, {
        status: 'skipped',
      });

      expect(doseLogs.where).toHaveBeenCalledWith({ id: 'dose-1' });
      expect(result.status).toBe('skipped');
    });

    it('still converges on a Prisma 7 slot-index race during dual-run', async () => {
      doseLogs.create.mockRejectedValue(prismaError('P2002', [SLOT_INDEX]));
      doseLogs.first.mockResolvedValue(doseLogRow());
      doseLogs.updateFirst.mockResolvedValue(doseLogRow({ status: 'skipped' }));

      const result = await repository.createOrUpdateOnSlot(input, {
        status: 'skipped',
      });

      expect(result.status).toBe('skipped');
    });

    it('treats a unique conflict from any other constraint as a conflict, not a race', async () => {
      doseLogs.create.mockRejectedValue(uniqueConflict('some_other_uniq'));

      await expect(
        repository.createOrUpdateOnSlot(input, { status: 'skipped' }),
      ).rejects.toMatchObject({
        failure: { kind: 'conflict', code: 'RESOURCE_CONFLICT' },
      });
      expect(doseLogs.updateFirst).not.toHaveBeenCalled();
    });

    it('reports a conflict when the winning row is no longer live', async () => {
      doseLogs.create.mockRejectedValue(uniqueConflict(SLOT_INDEX));
      doseLogs.first.mockResolvedValue(null);

      await expect(
        repository.createOrUpdateOnSlot(input, { status: 'skipped' }),
      ).rejects.toMatchObject({
        failure: { code: 'RESOURCE_CONFLICT' },
      });
      expect(doseLogs.updateFirst).not.toHaveBeenCalled();
    });

    it('leaves a non-conflict failure as-is', async () => {
      const original = new Error('connection lost');
      doseLogs.create.mockRejectedValue(original);

      await expect(
        repository.createOrUpdateOnSlot(input, { status: 'skipped' }),
      ).rejects.toBe(original);
    });
  });

  describe('update', () => {
    it('writes only the keys present in the patch', async () => {
      doseLogs.updateFirst.mockResolvedValue(doseLogRow());

      await repository.update('dose-1', {
        status: 'skipped',
        takenAt: null,
      });

      expect(doseLogs.where).toHaveBeenCalledWith({ id: 'dose-1' });
      expect(doseLogs.updateFirst).toHaveBeenCalledWith({
        status: 'skipped',
        takenAt: null,
      });
    });

    it('keeps an explicit null, which clears the column', async () => {
      doseLogs.updateFirst.mockResolvedValue(doseLogRow({ doseText: null }));

      await repository.update('dose-1', { doseText: null, note: null });

      expect(doseLogs.updateFirst).toHaveBeenCalledWith({
        doseText: null,
        note: null,
      });
    });

    it('maps a missing row to RESOURCE_NOT_FOUND', async () => {
      doseLogs.updateFirst.mockResolvedValue(null);

      await expect(
        repository.update('missing', { note: 'x' }),
      ).rejects.toBeInstanceOf(DomainFailureException);
    });

    it('rethrows unknown database errors', async () => {
      const original = new Error('connection lost');
      doseLogs.updateFirst.mockRejectedValue(original);

      await expect(repository.update('dose-1', { note: 'x' })).rejects.toBe(
        original,
      );
    });
  });

  describe('softDelete', () => {
    it('stamps deletedAt rather than removing the row', async () => {
      doseLogs.updateFirst.mockResolvedValue(doseLogRow());
      const at = new Date('2026-07-09T00:00:00.000Z');

      await repository.softDelete('dose-1', at);

      expect(doseLogs.updateFirst).toHaveBeenCalledWith({ deletedAt: at });
    });
  });

  describe('ownership probes', () => {
    it('looks the reminder up through the non-deleted view and returns its schedule', async () => {
      reminders.first.mockResolvedValue({
        userId: 'user-1',
        currentMedicineId: 'medicine-1',
        scheduledHour: 8,
        scheduledMinute: 30,
      });

      await expect(
        repository.findReminder('user-1', 'reminder-1'),
      ).resolves.toEqual({
        userId: 'user-1',
        currentMedicineId: 'medicine-1',
        scheduledHour: 8,
        scheduledMinute: 30,
      });
      expect(reminders.where).toHaveBeenCalledWith({
        id: 'reminder-1',
        userId: 'user-1',
        deletedAt: null,
      });
      expect(reminders.select).toHaveBeenCalledWith(
        'userId',
        'currentMedicineId',
        'scheduledHour',
        'scheduledMinute',
      );
    });

    it('scopes the current-medicine probe by owner', async () => {
      medicines.first.mockResolvedValue(null);

      await expect(
        repository.findOwnedCurrentMedicine('user-1', 'medicine-9'),
      ).resolves.toBeNull();
      expect(medicines.where).toHaveBeenCalledWith({
        id: 'medicine-9',
        userId: 'user-1',
      });
      expect(medicines.select).toHaveBeenCalledWith('userId');
    });
  });
});
