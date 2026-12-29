/**
 * Prisma mapping and fence tests for `PrismaSummaries`.
 *
 * The version rule itself lives in `domain/summary/summary.ts`; these tests cover
 * the storage half: the fence is applied against the **stored** version, the
 * unique-key race is re-checked, and rows map to the read shapes the reports
 * context consumes.
 */
import { DigestHistoryKind } from '../../../../common/contracts/prisma.js';
import { PrismaSummaries } from './summaries.js';
import type { PrismaService } from '../../../../prisma/index.js';

const T0 = new Date('2026-10-25T08:00:00.000Z');

function todayWrite(overrides: Record<string, unknown> = {}) {
  return {
    userId: 'user-1',
    scope: { kind: 'today' as const, date: '2026-10-25' },
    generatedAt: T0.toISOString(),
    summary: 'text',
    bullets: [{ kind: 'water', text: '300ml' }],
    actionLabel: 'a',
    action: 'b',
    confidenceNote: 'c',
    briefingGenerated: true,
    ...overrides,
  };
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    with: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    updateAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.with.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  collection.updateAndCount.mockResolvedValue(1);
  return collection;
}

describe('PrismaSummaries', () => {
  let repository: PrismaSummaries;
  let summaries: ReturnType<typeof buildCollection>;
  let prisma: PrismaService;

  beforeEach(() => {
    summaries = buildCollection();
    prisma = {
      orm: { AssistantSummaryHistory: summaries },
    } as unknown as PrismaService;
    repository = new PrismaSummaries(prisma);
  });

  it('derives the storage key from the scope, not from the caller', async () => {
    await repository.save(todayWrite({ sourceVersion: 1 }));

    expect(summaries.where).toHaveBeenCalledWith({
      userId: 'user-1',
      scopeKey: 'today:2026-10-25',
    });
    expect(summaries.select).toHaveBeenCalledWith('sourceVersion');
    expect(summaries.create).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeKey: 'today:2026-10-25',
        kind: DigestHistoryKind.today,
        date: '2026-10-25',
      }),
    );
  });

  it('refuses a write whose version is not newer than the stored one', async () => {
    summaries.first.mockResolvedValue({ sourceVersion: 3 } as never);

    const result = await repository.save(todayWrite({ sourceVersion: 3 }));

    expect(result).toEqual({ written: false });
    expect(summaries.updateAndCount).not.toHaveBeenCalled();
  });

  it('writes a strictly newer version', async () => {
    summaries.first.mockResolvedValue({ sourceVersion: 3 } as never);

    const result = await repository.save(todayWrite({ sourceVersion: 4 }));

    expect(result).toEqual({ written: true });
    expect(summaries.updateAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ sourceVersion: 4 }),
    );
  });

  it('re-checks the fence when another writer won the unique-key race', async () => {
    summaries.first
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ sourceVersion: 9 } as never);
    summaries.create.mockRejectedValue({ sqlState: '23505' });

    const result = await repository.save(todayWrite({ sourceVersion: 2 }));

    expect(result).toEqual({ written: false });
    expect(summaries.updateAndCount).not.toHaveBeenCalled();
  });

  it('returns no row for an unaddressable scope', async () => {
    const result = await repository.save({
      userId: 'user-1',
      scope: { kind: 'today', date: null },
      generatedAt: T0.toISOString(),
      summary: 'x',
    });

    expect(result).toEqual({ written: false });
  });

  it('maps a today row to the read shape', async () => {
    summaries.all.mockResolvedValue([
      {
        date: '2026-10-25',
        generatedAt: T0,
        summary: 's',
        bullets: [{ kind: 'water', text: '300ml' }],
        actionLabel: 'a',
        action: 'b',
        confidenceNote: 'c',
        briefingGenerated: true,
        sourceVersion: 2,
      },
    ] as never);

    const [record] = await repository.listRecentToday('user-1', 7);

    expect(record).toEqual(
      expect.objectContaining({
        date: '2026-10-25',
        bullets: [{ kind: 'water', text: '300ml' }],
        sourceVersion: 2,
      }),
    );
  });

  it('queries report rows by kind', async () => {
    await repository.listRecentReports('user-1', 6);

    expect(summaries.where).toHaveBeenCalledWith({
      userId: 'user-1',
      kind: DigestHistoryKind.report,
    });
    expect(summaries.limit).toHaveBeenCalledWith(6);
  });

  it('maps a report row payload into the read shape', async () => {
    summaries.first.mockResolvedValue({
      rangeKey: 'last_7_days',
      startDate: '2026-10-25',
      endDate: '2026-10-25',
      generatedAt: T0,
      summary: 's',
      bullets: [],
      actionLabel: '',
      action: '',
      confidenceNote: '',
      payload: {
        coverage: {
          medication: { trackedDays: 5, totalDays: 7 },
          water: { trackedDays: 5, totalDays: 7 },
          sleep: { trackedDays: 5, totalDays: 7 },
        },
        observedPattern: null,
        lowRiskAction: null,
        disclaimer: 'd',
      },
    } as never);

    const record = await repository.findReportByRange('user-1', {
      rangeKey: 'last_7_days',
    });

    expect(record?.disclaimer).toBe('d');
    expect(record?.coverage?.medication.trackedDays).toBe(5);
  });
});
