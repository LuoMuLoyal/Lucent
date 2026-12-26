import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { MedicineRiskRecordsStore } from './risk-records.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    select: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    updateAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.updateAndCount.mockResolvedValue(0);
  return collection;
}

describe('MedicineRiskRecordsStore', () => {
  let store: MedicineRiskRecordsStore;
  let records: ReturnType<typeof buildCollection>;
  let users: ReturnType<typeof buildCollection>;
  let reminders: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    records = buildCollection();
    users = buildCollection();
    reminders = buildCollection();
    prisma = {
      orm: {
        MedicineRiskCheckRecord: records,
        User: users,
        UserReminder: reminders,
      },
    } as unknown as DeepMocked<PrismaService>;
    store = new MedicineRiskRecordsStore(prisma);
  });

  it('lists risk-check rows for the user', async () => {
    records.all.mockResolvedValue([
      {
        checkType: 'static',
        result: { findings: [] },
        riskScore: 10,
        riskLevel: 'caution',
        isStale: false,
        createdAt: new Date('2026-07-10T08:00:00.000Z'),
        updatedAt: new Date('2026-07-10T08:00:00.000Z'),
      },
    ]);

    const rows = await store.listRecords('user-1');

    expect(records.where).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(rows[0]?.checkType).toBe('static');
  });

  it('marks every assessment stale', async () => {
    await store.markAllStale('user-1');
    expect(records.where).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(records.updateAndCount).toHaveBeenCalledWith({ isStale: true });
  });

  it('loads a live user snapshot and converts startedAt', async () => {
    users.first.mockResolvedValue({
      allergies: [],
      conditions: [],
      currentMedicines: [
        {
          id: 'med-1',
          source: 'drugbank',
          sourceRefId: 'DB1',
          displayName: 'Aspirin',
          startedAt: '2026-07-01',
          eventMedicines: [{ eventId: 'evt-1' }],
        },
      ],
    });

    const context = await store.loadContext('user-1', 100);

    expect(users.where).toHaveBeenCalledWith({
      id: 'user-1',
      deletedAt: null,
    });
    expect(context?.currentMedicines[0]?.startedAt).toEqual(
      new Date('2026-07-01T00:00:00.000Z'),
    );
    expect(context?.currentMedicines[0]?.eventIds).toEqual(['evt-1']);
  });

  it('lists active live reminders and converts date-only bounds', async () => {
    reminders.all.mockResolvedValue([
      {
        currentMedicineId: 'med-1',
        scheduledHour: 8,
        scheduledMinute: 0,
        daysOfWeek: null,
        startDate: '2026-07-01',
        endDate: null,
      },
    ]);

    const rows = await store.listReminders('user-1');

    expect(reminders.where).toHaveBeenCalledWith({
      userId: 'user-1',
      isActive: true,
      deletedAt: null,
    });
    expect(rows[0]?.startDate).toEqual(new Date('2026-07-01T00:00:00.000Z'));
  });
});
