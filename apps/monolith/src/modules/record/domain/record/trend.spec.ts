import {
  buildRecordTrendReport,
  RECORD_TREND_KINDS,
  RECORD_TREND_PERIOD_DAYS,
  resolveRecordTrendWindow,
  type RecordTrendSourceRow,
} from './trend.js';

function row(
  kind: RecordTrendSourceRow['kind'],
  occurredAt: string,
  overrides: Partial<RecordTrendSourceRow> = {},
): RecordTrendSourceRow {
  return {
    kind,
    occurredAt: new Date(`${occurredAt}T00:00:00.000Z`),
    value: null,
    unit: null,
    payload: null,
    ...overrides,
  };
}

describe('record trend aggregation', () => {
  it('resolves week and month windows with an equal previous window', () => {
    const anchor = new Date('2026-07-07T15:30:00.000Z');

    expect(resolveRecordTrendWindow(anchor, 'week')).toEqual({
      start: new Date('2026-07-01T00:00:00.000Z'),
      end: new Date('2026-07-07T00:00:00.000Z'),
      previousStart: new Date('2026-06-24T00:00:00.000Z'),
      previousEnd: new Date('2026-06-30T00:00:00.000Z'),
    });
    expect(RECORD_TREND_PERIOD_DAYS.month).toBe(30);

    const month = resolveRecordTrendWindow(anchor, 'month');
    expect(month.start.toISOString().slice(0, 10)).toBe('2026-06-08');
    expect(month.end.toISOString().slice(0, 10)).toBe('2026-07-07');
    expect(month.previousEnd.toISOString().slice(0, 10)).toBe('2026-06-07');
    expect(month.previousStart.toISOString().slice(0, 10)).toBe('2026-05-09');
  });

  it('aggregates water ml only, keeps gaps distinct from zero and computes delta', () => {
    const report = buildRecordTrendReport(
      [
        row('water', '2026-07-01', { value: '250', unit: 'ml' }),
        row('water', '2026-07-02', { value: '1', unit: 'cup' }),
        row('water', '2026-07-03', { value: '500', unit: 'ml' }),
        row('water', '2026-07-07', { value: '100', unit: 'ML' }),
        row('water', '2026-06-25', { value: '250', unit: 'ml' }),
        row('water', '2026-06-26', { value: '250', unit: 'ml' }),
      ],
      new Date('2026-07-07T00:00:00.000Z'),
      'week',
    );

    expect(report.aggregates.map((item) => item.kind)).toEqual(
      RECORD_TREND_KINDS,
    );
    expect(report.windowStart).toBe('2026-07-01');
    expect(report.windowEnd).toBe('2026-07-07');
    expect(report.previousWindowStart).toBe('2026-06-24');
    expect(report.previousWindowEnd).toBe('2026-06-30');

    const water = report.aggregates.find((item) => item.kind === 'water');
    expect(water).toBeDefined();
    expect(water?.recordedDays).toBe(4);
    expect(water?.points).toHaveLength(7);
    expect(water?.points[0]).toEqual({
      date: '2026-07-01',
      recorded: true,
      value: 250,
    });
    expect(water?.points[1]).toEqual({
      date: '2026-07-02',
      recorded: true,
      value: null,
    });
    expect(water?.points[3]).toEqual({
      date: '2026-07-04',
      recorded: false,
      value: null,
    });
    expect(water?.mean).toBeCloseTo(850 / 3, 10);
    expect(water?.previousMean).toBe(250);
    expect(water?.delta).toBeCloseTo(850 / 3 - 250, 10);

    const allOthers = report.aggregates.filter((item) => item.kind !== 'water');
    expect(
      allOthers.every(
        (item) =>
          item.recordedDays === 0 &&
          item.mean === null &&
          item.previousMean === null &&
          item.delta === null &&
          item.points.every((point) => !point.recorded && point.value === null),
      ),
    ).toBe(true);
  });

  it('sums structured sleep minutes, falls back to numeric hours and counts other kinds', () => {
    const report = buildRecordTrendReport(
      [
        row('sleep', '2026-07-01', {
          payload: { durationMinutes: 420 },
        }),
        row('sleep', '2026-07-02', {
          payload: { durationMinutes: 450 },
        }),
        row('sleep', '2026-06-25', { value: '8' }),
        row('meal', '2026-07-01'),
        row('meal', '2026-07-01'),
        row('mood', '2026-07-01'),
        row('vital', '2026-07-01'),
        row('symptom', '2026-07-01'),
        row('activity', '2026-07-01'),
        row('note', '2026-07-01'),
      ],
      new Date('2026-07-07T00:00:00.000Z'),
      'week',
    );

    const sleep = report.aggregates.find((item) => item.kind === 'sleep');
    expect(sleep?.recordedDays).toBe(2);
    expect(sleep?.mean).toBeCloseTo(7.25, 10);
    expect(sleep?.previousMean).toBe(8);
    expect(sleep?.delta).toBeCloseTo(-0.75, 10);

    expect(report.aggregates.find((item) => item.kind === 'meal')?.mean).toBe(
      2,
    );
    for (const kind of ['mood', 'vital', 'symptom', 'activity', 'note']) {
      expect(report.aggregates.find((item) => item.kind === kind)?.mean).toBe(
        1,
      );
    }
  });

  it('returns an all-gap report when there are no records in either window', () => {
    const report = buildRecordTrendReport(
      [row('water', '2026-01-01', { value: '250', unit: 'ml' })],
      new Date('2026-07-07T00:00:00.000Z'),
      'week',
    );

    expect(report.aggregates).toHaveLength(RECORD_TREND_KINDS.length);
    expect(
      report.aggregates.every(
        (item) =>
          item.recordedDays === 0 &&
          item.mean === null &&
          item.previousMean === null &&
          item.delta === null,
      ),
    ).toBe(true);
  });
});
