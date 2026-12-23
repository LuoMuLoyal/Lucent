import type { RecordTrendSourceRow } from '../../domain/record/trend.js';
import type { Records } from '../../domain/record/records.js';
import { GetTrends } from './get-trends.js';

function sourceRow(
  overrides: Partial<RecordTrendSourceRow> = {},
): RecordTrendSourceRow {
  return {
    kind: 'water',
    occurredAt: new Date('2026-07-01T00:00:00.000Z'),
    value: '250',
    unit: 'ml',
    payload: null,
    ...overrides,
  };
}

describe('GetTrends', () => {
  it('defaults to a weekly window and queries the previous window through the anchor', async () => {
    const listTrendRows = vi.fn().mockResolvedValue([sourceRow()]);
    const useCase = new GetTrends({
      listTrendRows,
    } as unknown as Records);

    const report = await useCase.execute('user-1', '2026-07-07');

    expect(listTrendRows).toHaveBeenCalledWith(
      'user-1',
      new Date('2026-06-24T00:00:00.000Z'),
      new Date('2026-07-07T00:00:00.000Z'),
    );
    expect(report.period).toBe('week');
    expect(report.windowStart).toBe('2026-07-01');
    expect(report.windowEnd).toBe('2026-07-07');
    expect(report.previousWindowStart).toBe('2026-06-24');
    expect(report.previousWindowEnd).toBe('2026-06-30');
  });

  it('queries both 30-day windows for the monthly period', async () => {
    const listTrendRows = vi.fn().mockResolvedValue([]);
    const useCase = new GetTrends({
      listTrendRows,
    } as unknown as Records);

    const report = await useCase.execute('user-1', '2026-07-07', 'month');

    expect(listTrendRows).toHaveBeenCalledWith(
      'user-1',
      new Date('2026-05-09T00:00:00.000Z'),
      new Date('2026-07-07T00:00:00.000Z'),
    );
    expect(report.period).toBe('month');
    expect(report.windowStart).toBe('2026-06-08');
    expect(report.previousWindowStart).toBe('2026-05-09');
    expect(report.previousWindowEnd).toBe('2026-06-07');
  });
});
