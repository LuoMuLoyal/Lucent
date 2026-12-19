import {
  buildLabTrends,
  resolveLabFlag,
  type LabResultFact,
  type LabFlag,
} from './labs.js';

function fact(overrides: Partial<LabResultFact> = {}): LabResultFact {
  return {
    reportId: 'r1',
    occurredAt: new Date('2026-06-01T00:00:00.000Z'),
    name: 'Hb',
    value: 130,
    unit: 'g/L',
    low: 120,
    high: 160,
    rangeText: '120-160',
    flag: 'normal',
    ...overrides,
  };
}

describe('labs domain', () => {
  it('derives flags from value and range without inventing unknown data', () => {
    expect(resolveLabFlag({ value: 10, low: 20, high: 30 })).toBe('low');
    expect(resolveLabFlag({ value: 40, low: 20, high: 30 })).toBe('high');
    expect(resolveLabFlag({ value: 25, low: 20, high: 30 })).toBe('normal');
    expect(resolveLabFlag({ value: 25 })).toBe('unknown');
    expect(resolveLabFlag({})).toBe('unknown');
    expect(resolveLabFlag({ value: 25, low: 20, high: 30, flag: 'low' })).toBe(
      'low',
    );
  });

  it('groups numeric results by name and computes delta/percentage', () => {
    const facts = [
      fact({ reportId: 'r1', value: 130, occurredAt: new Date('2026-06-01') }),
      fact({ reportId: 'r2', value: 143, occurredAt: new Date('2026-06-10') }),
      fact({
        reportId: 'r2',
        name: 'Note',
        value: null,
        flag: 'unknown' as LabFlag,
      }),
    ];
    const result = buildLabTrends(facts, 10);
    expect(result.total).toBe(1);
    expect(result.series[0]).toMatchObject({ name: 'Hb', unit: 'g/L' });
    expect(result.series[0]?.points).toHaveLength(2);
    expect(result.series[0]?.points[0]).toMatchObject({
      delta: null,
      deltaPct: null,
    });
    expect(result.series[0]?.points[1]).toMatchObject({
      occurredAt: '2026-06-10',
      delta: 13,
      deltaPct: 10,
    });
  });

  it('handles a zero baseline and limits series count', () => {
    expect(
      buildLabTrends(
        [
          fact({ value: 0, occurredAt: new Date('2026-06-01') }),
          fact({ value: 5, occurredAt: new Date('2026-06-02') }),
        ],
        10,
      ).series[0]?.points[1]?.deltaPct,
    ).toBeNull();
    expect(
      buildLabTrends([fact({ name: 'A' }), fact({ name: 'B' })], 1).total,
    ).toBe(2);
  });
});
