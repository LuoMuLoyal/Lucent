import {
  MOOD_SCORE_MAX,
  MOOD_SCORE_MIN,
  moodLabelForScore,
  parseMoodScore,
} from './mood-score.js';

describe('mood-score', () => {
  it('reads structured moodLevel and moodLabel from payload', () => {
    expect(
      parseMoodScore({
        value: null,
        payload: { moodLevel: 5, moodLabel: 'great' },
      }),
    ).toBe(5);
    expect(
      parseMoodScore({ value: null, payload: { moodLabel: 'okay' } }),
    ).toBe(3);
    expect(
      parseMoodScore({ value: null, payload: { moodLabel: ' TERRIBLE ' } }),
    ).toBe(1);
  });

  it('falls back to a numeric value within the 1–5 scale', () => {
    expect(parseMoodScore({ value: '4', payload: null })).toBe(4);
    expect(parseMoodScore({ value: '2', payload: {} })).toBe(2);
    expect(parseMoodScore({ value: ' 3 ', payload: null })).toBe(3);
  });

  it('never guesses a score from the title or display text', () => {
    expect(parseMoodScore({ value: null, payload: null })).toBeNull();
    expect(parseMoodScore({ value: 'good', payload: null })).toBeNull();
    expect(
      parseMoodScore({
        value: null,
        payload: { title: '很好', moodLabel: 'unknown_mood' },
      }),
    ).toBeNull();
  });

  it('rejects out-of-range and malformed structured values', () => {
    expect(parseMoodScore({ value: '9', payload: null })).toBeNull();
    expect(parseMoodScore({ value: '0', payload: null })).toBeNull();
    expect(
      parseMoodScore({ value: null, payload: { moodLevel: 6 } }),
    ).toBeNull();
    expect(parseMoodScore({ value: null, payload: [1, 2] })).toBeNull();
  });

  it('maps canonical labels to and from the 1–5 scale', () => {
    expect(MOOD_SCORE_MIN).toBe(1);
    expect(MOOD_SCORE_MAX).toBe(5);
    expect(moodLabelForScore(5)).toBe('great');
    expect(moodLabelForScore(3)).toBe('okay');
    expect(moodLabelForScore(1)).toBe('terrible');
    expect(moodLabelForScore(0)).toBeNull();
    expect(moodLabelForScore(6)).toBeNull();
    expect(moodLabelForScore(3.5)).toBeNull();
  });
});
