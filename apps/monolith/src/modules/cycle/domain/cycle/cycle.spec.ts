import { isValidCycleRange, normalizeSymptoms } from './cycle.js';

describe('cycle domain', () => {
  it('trims, dedupes and caps symptoms', () => {
    expect(
      normalizeSymptoms([' cramps ', 'cramps', '', 3, 'headache']),
    ).toEqual(['cramps', 'headache']);
    expect(normalizeSymptoms(null)).toEqual([]);
    expect(
      normalizeSymptoms(Array.from({ length: 30 }, (_, i) => `s${i}`)),
    ).toHaveLength(20);
  });

  it('validates inclusive month-scale ranges', () => {
    expect(
      isValidCycleRange(
        new Date('2026-06-01T00:00:00.000Z'),
        new Date('2026-06-30T00:00:00.000Z'),
      ),
    ).toBe(true);
    expect(
      isValidCycleRange(
        new Date('2026-06-30T00:00:00.000Z'),
        new Date('2026-06-01T00:00:00.000Z'),
      ),
    ).toBe(false);
    expect(
      isValidCycleRange(
        new Date('2026-01-01T00:00:00.000Z'),
        new Date('2027-06-01T00:00:00.000Z'),
      ),
    ).toBe(false);
  });
});
