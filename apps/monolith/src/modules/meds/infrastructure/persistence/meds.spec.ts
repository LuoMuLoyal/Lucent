import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { PrismaMeds } from './meds.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    upsert: vi.fn(),
    deleteAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.deleteAndCount.mockResolvedValue(0);
  return collection;
}

describe('PrismaMeds', () => {
  let repository: PrismaMeds;
  let stock: ReturnType<typeof buildCollection>;
  let taper: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  beforeEach(() => {
    stock = buildCollection();
    taper = buildCollection();
    prisma = {
      orm: {
        MedStock: stock,
        MedTaper: taper,
      },
    } as unknown as DeepMocked<PrismaService>;
    repository = new PrismaMeds(prisma);
  });

  it('lists stock and converts refillAt to a Date', async () => {
    stock.all.mockResolvedValue([
      {
        medId: 'med-1',
        stock: 10,
        total: 30,
        refillAt: '2026-07-20',
        updatedAt: new Date('2026-07-10T08:00:00.000Z'),
      },
    ]);

    const rows = await repository.listStock('user-1');

    expect(stock.where).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(rows[0]?.refillAt).toEqual(new Date('2026-07-20T00:00:00.000Z'));
  });

  it('upserts stock on medId and writes refillAt as a date-only string', async () => {
    stock.upsert.mockResolvedValue({
      medId: 'med-1',
      stock: 8,
      total: 30,
      refillAt: '2026-07-20',
      updatedAt: new Date('2026-07-10T08:00:00.000Z'),
    });

    await repository.saveStock('user-1', 'med-1', {
      stock: 8,
      total: 30,
      refillAt: new Date('2026-07-20T00:00:00.000Z'),
    });

    expect(stock.upsert).toHaveBeenCalledWith({
      conflictOn: ['medId'],
      create: {
        userId: 'user-1',
        medId: 'med-1',
        stock: 8,
        total: 30,
        refillAt: '2026-07-20',
      },
      update: {
        stock: 8,
        total: 30,
        refillAt: '2026-07-20',
      },
    });
  });

  it('deletes stock for the owner and medicine', async () => {
    await repository.deleteStock('user-1', 'med-1');
    expect(stock.where).toHaveBeenCalledWith({
      userId: 'user-1',
      medId: 'med-1',
    });
    expect(stock.deleteAndCount).toHaveBeenCalled();
  });

  it('reads a taper and converts startsOn to a Date', async () => {
    taper.first.mockResolvedValue({
      medId: 'med-1',
      startsOn: '2026-07-01',
      phases: [{ dose: 10, unit: 'mg', days: 7 }],
      updatedAt: new Date('2026-07-10T08:00:00.000Z'),
    });

    const row = await repository.findTaper('user-1', 'med-1');

    expect(taper.where).toHaveBeenCalledWith({
      userId: 'user-1',
      medId: 'med-1',
    });
    expect(row?.startsOn).toEqual(new Date('2026-07-01T00:00:00.000Z'));
    expect(row?.phases).toEqual([{ dose: 10, unit: 'mg', days: 7 }]);
  });

  it('upserts taper phases as JSON', async () => {
    taper.upsert.mockResolvedValue({
      medId: 'med-1',
      startsOn: '2026-07-01',
      phases: [{ dose: 10, unit: 'mg', days: 7 }],
      updatedAt: new Date('2026-07-10T08:00:00.000Z'),
    });

    await repository.saveTaper('user-1', 'med-1', {
      startsOn: new Date('2026-07-01T00:00:00.000Z'),
      phases: [{ dose: 10, unit: 'mg', days: 7 }],
    });

    expect(taper.upsert).toHaveBeenCalledWith({
      conflictOn: ['medId'],
      create: {
        userId: 'user-1',
        medId: 'med-1',
        startsOn: '2026-07-01',
        phases: [{ dose: 10, unit: 'mg', days: 7 }],
      },
      update: {
        startsOn: '2026-07-01',
        phases: [{ dose: 10, unit: 'mg', days: 7 }],
      },
    });
  });
});
