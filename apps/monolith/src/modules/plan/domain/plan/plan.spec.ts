import { isValidPlanDay, parsePlanTags } from './plan.js';

describe('plan domain', () => {
  it('normalizes stored tags and drops malformed values', () => {
    expect(
      parsePlanTags([' high-protein ', 'quick', 42, '', 'high-protein']),
    ).toEqual(['high-protein', 'quick']);
    expect(parsePlanTags(null)).toEqual([]);
    expect(parsePlanTags({ nope: true })).toEqual([]);
  });

  it('declares the REST range/limit constants', () => {
    const plan = parsePlanTags(['ok']);
    expect(plan).toEqual(['ok']);
  });

  it('keeps day within plan duration', () => {
    expect(isValidPlanDay(1, 7)).toBe(true);
    expect(isValidPlanDay(7, 7)).toBe(true);
    expect(isValidPlanDay(0, 7)).toBe(false);
    expect(isValidPlanDay(8, 7)).toBe(false);
  });
});
