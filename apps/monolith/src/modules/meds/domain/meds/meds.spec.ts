import {
  buildDoseHistory,
  normalizeTaperPhase,
  parseMonthRange,
  parseTaperPhases,
  toDatedPhases,
} from './meds.js';

describe('meds domain', () => {
  it('validates and parses taper phases', () => {
    expect(normalizeTaperPhase({ dose: 5, unit: 'mg' })).toEqual({
      dose: 5,
      unit: 'mg',
      days: null,
    });
    expect(normalizeTaperPhase({ dose: 0, unit: 'mg' })).toBeNull();
    expect(normalizeTaperPhase({ dose: 5, unit: 'mg', days: 0 })).toBeNull();
    expect(parseTaperPhases([{ dose: 2.5, unit: 'mg', days: 7 }])).toEqual([
      { dose: 2.5, unit: 'mg', days: 7 },
    ]);
    expect(parseTaperPhases('bad')).toEqual([]);
    expect(
      parseTaperPhases([
        { dose: 2.5, unit: 'mg' },
        { dose: -1, unit: 'mg' },
      ]),
    ).toEqual([]);
  });

  it('derives dated phase ranges from the start date', () => {
    const start = new Date('2026-06-01T00:00:00.000Z');
    const dated = toDatedPhases(start, [
      { dose: 10, unit: 'mg', days: 7 },
      { dose: 5, unit: 'mg', days: 7 },
      { dose: 2.5, unit: 'mg', days: null },
      { dose: 1, unit: 'mg', days: 3 },
    ]);
    expect(dated[0]).toMatchObject({ days: 7 });
    expect(dated[0]?.startsOn?.toISOString().slice(0, 10)).toBe('2026-06-01');
    expect(dated[0]?.endsOn?.toISOString().slice(0, 10)).toBe('2026-06-07');
    expect(dated[1]?.startsOn?.toISOString().slice(0, 10)).toBe('2026-06-08');
    expect(dated[1]?.endsOn?.toISOString().slice(0, 10)).toBe('2026-06-14');
    expect(dated[2]?.endsOn).toBeNull();
    expect(dated[3]?.startsOn).toBeNull();
    expect(dated[3]?.endsOn).toBeNull();
  });

  it('parses YYYY-MM and aggregates monthly dose facts', () => {
    expect(parseMonthRange('2026-06')).not.toBeNull();
    expect(parseMonthRange('2026-13')).toBeNull();
    expect(parseMonthRange('2026-6')).toBeNull();
    const range = parseMonthRange('2028-02');
    expect(range?.end.toISOString().slice(0, 10)).toBe('2028-02-29');

    const history = buildDoseHistory('2026-06', [
      { scheduledFor: new Date('2026-06-01'), status: 'taken' },
      { scheduledFor: new Date('2026-06-01'), status: 'skipped' },
      { scheduledFor: new Date('2026-06-02'), status: 'missed' },
      { scheduledFor: new Date('2026-06-03'), status: 'planned' },
    ]);
    expect(history.days).toEqual([
      { date: '2026-06-01', taken: 1, skipped: 1, missed: 0, planned: 0 },
      { date: '2026-06-02', taken: 0, skipped: 0, missed: 1, planned: 0 },
      { date: '2026-06-03', taken: 0, skipped: 0, missed: 0, planned: 1 },
    ]);
    expect(history.totals).toEqual({
      taken: 1,
      skipped: 1,
      missed: 1,
      planned: 1,
    });
    expect(history.adherence).toBeCloseTo(1 / 3);
    expect(buildDoseHistory('2026-06', []).adherence).toBeNull();
  });
});
