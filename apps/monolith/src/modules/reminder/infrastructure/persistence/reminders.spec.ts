import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';

import { PrismaReminders } from './reminders.js';
import { PrismaTransactionRunner } from '../../../../common/index.js';
import type { PrismaService } from '../../../../prisma/index.js';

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
    orderBy: vi.fn(),
    select: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    updateAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  return collection;
}

function reminderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'rem-1',
    userId: 'user-1',
    currentMedicineId: null,
    label: 'Morning',
    scheduledHour: 8,
    scheduledMinute: 0,
    daysOfWeek: null,
    startDate: null,
    endDate: null,
    isActive: true,
    note: null,
    deletedAt: null,
    createdAt: new Date('2026-06-08T12:00:00.000Z'),
    updatedAt: new Date('2026-06-08T12:00:00.000Z'),
    ...overrides,
  };
}

describe('PrismaReminders', () => {
  let repository: PrismaReminders;
  let reminders: ReturnType<typeof buildCollection>;
  let deliveries: ReturnType<typeof buildCollection>;
  let medicines: ReturnType<typeof buildCollection>;
  let drugs: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    reminders = buildCollection();
    deliveries = buildCollection();
    medicines = buildCollection();
    drugs = buildCollection();
    prisma = {
      orm: {
        UserReminder: reminders,
        UserReminderDelivery: deliveries,
        UserCurrentMedicine: medicines,
        DrugbankDrug: drugs,
      },
      db: {
        transaction: vi.fn(),
      },
    } as unknown as DeepMocked<PrismaService>;

    repository = new PrismaReminders(
      prisma,
      new PrismaTransactionRunner(prisma),
    );
  });

  describe('listActiveFacts (reader port)', () => {
    it('selects the reminder id, which consumers use as the slot key', async () => {
      reminders.all.mockResolvedValue([]);

      await repository.listActiveFacts('user-1');

      expect(reminders.select).toHaveBeenCalledWith(
        'id',
        'currentMedicineId',
        'scheduledHour',
        'scheduledMinute',
        'daysOfWeek',
        'startDate',
        'endDate',
        'createdAt',
      );
    });
  });

  describe('listCurrentMedicines (reader port)', () => {
    it('reads only current medicines, oldest-first, capped', async () => {
      medicines.all.mockResolvedValue([]);

      await repository.listCurrentMedicines('user-1');

      expect(medicines.where).toHaveBeenCalledWith({
        userId: 'user-1',
        isCurrent: true,
      });
      expect(medicines.select).toHaveBeenCalledWith(
        'id',
        'displayName',
        'source',
        'sourceRefId',
      );
      expect(medicines.limit).toHaveBeenCalledWith(500);
    });

    it('resolves half_life for drugbank entries only', async () => {
      medicines.all.mockResolvedValue([
        {
          id: 'med-1',
          displayName: 'Aspirin',
          source: 'drugbank',
          sourceRefId: 'DB00945',
        },
        {
          id: 'med-2',
          displayName: 'Local product',
          source: 'cn',
          sourceRefId: 'DB00945',
        },
        {
          id: 'med-3',
          displayName: 'Manual entry',
          source: 'manual',
          sourceRefId: null,
        },
      ]);
      drugs.all.mockResolvedValue([
        { drugbankId: 'DB00945', halfLife: '3 hours' },
      ]);

      const result = await repository.listCurrentMedicines('user-1');

      expect(result).toEqual([
        { id: 'med-1', displayName: 'Aspirin', halfLife: '3 hours' },
        { id: 'med-2', displayName: 'Local product', halfLife: null },
        { id: 'med-3', displayName: 'Manual entry', halfLife: null },
      ]);
    });

    it('skips the knowledge query when nothing is drugbank-sourced', async () => {
      medicines.all.mockResolvedValue([
        {
          id: 'med-1',
          displayName: 'Manual',
          source: 'manual',
          sourceRefId: null,
        },
      ]);

      const result = await repository.listCurrentMedicines('user-1');

      expect(drugs.where).not.toHaveBeenCalled();
      expect(result).toEqual([
        { id: 'med-1', displayName: 'Manual', halfLife: null },
      ]);
    });

    it('reports null when the catalogued drug records no half-life', async () => {
      medicines.all.mockResolvedValue([
        {
          id: 'med-1',
          displayName: 'Aspirin',
          source: 'drugbank',
          sourceRefId: 'DB00945',
        },
      ]);
      drugs.all.mockResolvedValue([{ drugbankId: 'DB00945', halfLife: null }]);

      const result = await repository.listCurrentMedicines('user-1');

      expect(result[0]?.halfLife).toBeNull();
    });
  });

  describe('listReminders', () => {
    it('queries live rows for the user', async () => {
      reminders.all.mockResolvedValue([]);

      await repository.listReminders('user-1', false);

      expect(reminders.where).toHaveBeenCalledWith({
        userId: 'user-1',
        deletedAt: null,
      });
    });

    it('adds isActive when requested', async () => {
      reminders.all.mockResolvedValue([]);

      await repository.listReminders('user-1', true);

      expect(reminders.where).toHaveBeenCalledWith({
        userId: 'user-1',
        deletedAt: null,
        isActive: true,
      });
    });
  });

  describe('createReminder', () => {
    it('creates with provided data', async () => {
      reminders.create.mockResolvedValue(reminderRow());

      const result = await collectResult(
        repository.createReminder({
          userId: 'user-1',
          currentMedicineId: null,
          label: 'Morning',
          scheduledHour: 8,
          scheduledMinute: 0,
          daysOfWeek: null,
          startDate: null,
          endDate: null,
          isActive: true,
          note: null,
        }),
      );

      expect(result).toMatchObject({
        ok: true,
        value: { id: 'rem-1', label: 'Morning' },
      });
      expect(reminders.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          label: 'Morning',
          scheduledHour: 8,
        }),
      );
    });

    it('maps a unique constraint violation to RESOURCE_CONFLICT', async () => {
      reminders.create.mockRejectedValue(
        Object.assign(new Error('unique'), { sqlState: '23505' }),
      );

      const result = await collectResult(
        repository.createReminder({
          userId: 'user-1',
          currentMedicineId: null,
          label: null,
          scheduledHour: 8,
          scheduledMinute: 0,
          daysOfWeek: null,
          startDate: null,
          endDate: null,
          isActive: true,
          note: null,
        }),
      );

      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'conflict', code: 'RESOURCE_CONFLICT' },
      });
    });

    it('rethrows unknown database errors', async () => {
      reminders.create.mockRejectedValue(new Error('connection lost'));

      await expect(
        repository.createReminder({
          userId: 'user-1',
          currentMedicineId: null,
          label: null,
          scheduledHour: 8,
          scheduledMinute: 0,
          daysOfWeek: null,
          startDate: null,
          endDate: null,
          isActive: true,
          note: null,
        }),
      ).rejects.toThrow('connection lost');
    });
  });

  describe('updateReminder', () => {
    it('updates with id and data', async () => {
      reminders.updateFirst.mockResolvedValue(
        reminderRow({ label: 'Updated' }),
      );

      const result = await collectResult(
        repository.updateReminder('rem-1', { label: 'Updated' }),
      );

      expect(result).toMatchObject({
        ok: true,
        value: { id: 'rem-1', label: 'Updated' },
      });
      expect(reminders.where).toHaveBeenCalledWith({ id: 'rem-1' });
      expect(reminders.updateFirst).toHaveBeenCalledWith({ label: 'Updated' });
    });

    it('maps a missing record to RESOURCE_NOT_FOUND', async () => {
      reminders.updateFirst.mockResolvedValue(null);

      const result = await collectResult(
        repository.updateReminder('missing', { label: 'x' }),
      );

      expect(result).toMatchObject({
        ok: false,
        error: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
      });
    });

    it('rethrows unknown database errors', async () => {
      reminders.updateFirst.mockRejectedValue(new Error('connection lost'));

      await expect(
        repository.updateReminder('rem-1', { label: 'x' }),
      ).rejects.toThrow('connection lost');
    });
  });

  describe('listDeliveries', () => {
    it('queries with user filter', async () => {
      deliveries.all.mockResolvedValue([]);

      await repository.listDeliveries({ userId: 'user-1' }, 20);

      expect(deliveries.where).toHaveBeenCalledWith({ userId: 'user-1' });
    });

    it('applies the date window and limit', async () => {
      deliveries.all.mockResolvedValue([]);

      await repository.listDeliveries(
        {
          userId: 'user-1',
          scheduledFrom: new Date('2026-06-10T00:00:00.000Z'),
          scheduledTo: new Date('2026-06-11T00:00:00.000Z'),
        },
        10,
      );

      expect(deliveries.where).toHaveBeenCalledWith({ userId: 'user-1' });
      expect(deliveries.limit).toHaveBeenCalledWith(10);
    });
  });

  describe('findOwnedReminder', () => {
    it('queries with id and deletedAt filter', async () => {
      reminders.first.mockResolvedValue(null);

      await repository.findOwnedReminder('rem-1');

      expect(reminders.where).toHaveBeenCalledWith({
        id: 'rem-1',
        deletedAt: null,
      });
      expect(reminders.select).toHaveBeenCalledWith(
        'userId',
        'startDate',
        'endDate',
      );
    });
  });

  describe('findCurrentMedicine', () => {
    it('queries by id, userId, and isCurrent', async () => {
      medicines.first.mockResolvedValue({
        id: 'med-1',
        userId: 'user-1',
      });

      const result = await repository.findCurrentMedicine('med-1', 'user-1');

      expect(result).toMatchObject({ id: 'med-1', userId: 'user-1' });
      expect(medicines.where).toHaveBeenCalledWith({
        id: 'med-1',
        userId: 'user-1',
        isCurrent: true,
      });
      expect(medicines.select).toHaveBeenCalledWith('id', 'userId');
    });

    it('returns null when not found', async () => {
      medicines.first.mockResolvedValue(null);
      expect(
        await repository.findCurrentMedicine('missing', 'user-1'),
      ).toBeNull();
    });
  });
});
