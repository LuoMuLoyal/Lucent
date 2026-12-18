import {
  parseMoodScore,
  parseSymptomSeverityScore,
} from './dimension-values.js';

describe('dimension-values', () => {
  it('prefers structured mood payload over display text', () => {
    expect(
      parseMoodScore({
        value: 'bad',
        title: '很好',
        payload: { moodLevel: 5, moodLabel: 'great' },
      }),
    ).toBe(5);
    expect(
      parseMoodScore({
        value: null,
        title: 'whatever',
        payload: { moodLabel: 'okay' },
      }),
    ).toBe(3);
  });

  it('falls back to numeric value and localized title keywords', () => {
    expect(parseMoodScore({ value: '4', title: null, payload: null })).toBe(4);
    expect(parseMoodScore({ value: null, title: 'Good', payload: null })).toBe(
      4,
    );
    expect(
      parseMoodScore({ value: null, title: '今天很难过', payload: null }),
    ).toBe(2);
    expect(
      parseMoodScore({ value: null, title: '???', payload: null }),
    ).toBeNull();
    expect(
      parseMoodScore({ value: '9', title: null, payload: null }),
    ).toBeNull();
  });

  it('maps only structured symptom severity and treats unknown as no observation', () => {
    expect(parseSymptomSeverityScore({ severity: 'mild' })).toBe(1);
    expect(parseSymptomSeverityScore({ severity: 'moderate' })).toBe(2);
    expect(parseSymptomSeverityScore({ severity: 'severe' })).toBe(3);
    expect(parseSymptomSeverityScore({ severity: 'unknown' })).toBeNull();
    expect(parseSymptomSeverityScore({ severity: 'severe-ish' })).toBeNull();
    expect(parseSymptomSeverityScore(null)).toBeNull();
  });
});
