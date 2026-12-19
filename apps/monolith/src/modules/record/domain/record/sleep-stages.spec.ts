import { DailyRecord } from './daily-record.js';
import {
  SLEEP_STAGES_MAX_COUNT,
  isValidSleepStages,
  parseSleepStages,
} from './sleep-stages.js';

const baseSleep = {
  startedAt: '2026-07-01T23:00:00.000Z',
  endedAt: '2026-07-02T06:00:00.000Z',
  durationMinutes: 420,
  sleepType: 'nightSleep',
};

const validStages = [
  {
    stage: 'light',
    startAt: '2026-07-01T23:00:00.000Z',
    endAt: '2026-07-01T23:45:00.000Z',
  },
  {
    stage: 'deep',
    startAt: '2026-07-01T23:45:00.000Z',
    endAt: '2026-07-02T00:30:00.000Z',
  },
  {
    stage: 'rem',
    startAt: '2026-07-02T00:30:00.000Z',
    endAt: '2026-07-02T01:00:00.000Z',
  },
];

describe('sleep stages', () => {
  it('accepts a sleep payload without stages (legacy records remain valid)', () => {
    expect(DailyRecord.validatePayload('sleep', baseSleep)).toBeNull();
    expect(parseSleepStages(baseSleep)).toBeNull();
  });

  it('accepts valid ordered non-overlapping stages', () => {
    expect(
      DailyRecord.validatePayload('sleep', {
        ...baseSleep,
        sleepStages: validStages,
      }),
    ).toBeNull();
    expect(
      parseSleepStages({ ...baseSleep, sleepStages: validStages }),
    ).toEqual(validStages);
  });

  it('rejects unknown stage vocabulary and malformed intervals', () => {
    expect(
      DailyRecord.validatePayload('sleep', {
        ...baseSleep,
        sleepStages: [
          {
            stage: 'unknown',
            startAt: '2026-07-01T23:00:00.000Z',
            endAt: '2026-07-01T23:30:00.000Z',
          },
        ],
      }),
    ).toBe('sleep-stages-invalid');
    expect(
      DailyRecord.validatePayload('sleep', {
        ...baseSleep,
        sleepStages: [
          {
            stage: 'light',
            startAt: '2026-07-01T23:30:00.000Z',
            endAt: '2026-07-01T23:30:00.000Z',
          },
        ],
      }),
    ).toBe('sleep-stages-invalid');
    expect(
      DailyRecord.validatePayload('sleep', {
        ...baseSleep,
        sleepStages: 'not-an-array',
      }),
    ).toBe('sleep-stages-invalid');
  });

  it('rejects out-of-order or overlapping intervals', () => {
    expect(isValidSleepStages([validStages[1], validStages[0]])).toBe(false);
    expect(
      isValidSleepStages([
        validStages[0],
        {
          stage: 'rem',
          startAt: '2026-07-01T23:30:00.000Z',
          endAt: '2026-07-02T00:15:00.000Z',
        },
      ]),
    ).toBe(false);
  });

  it('requires stages to lie within the record sleep interval when present', () => {
    expect(
      DailyRecord.validatePayload('sleep', {
        ...baseSleep,
        sleepStages: [
          {
            stage: 'awake',
            startAt: '2026-07-01T22:30:00.000Z',
            endAt: '2026-07-01T23:10:00.000Z',
          },
        ],
      }),
    ).toBe('sleep-stages-invalid');
    expect(
      DailyRecord.validatePayload('sleep', {
        ...baseSleep,
        sleepStages: [
          {
            stage: 'awake',
            startAt: '2026-07-02T05:50:00.000Z',
            endAt: '2026-07-02T06:10:00.000Z',
          },
        ],
      }),
    ).toBe('sleep-stages-invalid');
  });

  it('enforces the interval count limit', () => {
    const tooMany = Array.from(
      { length: SLEEP_STAGES_MAX_COUNT + 1 },
      (_, i) => ({
        stage: 'light',
        startAt: new Date(Date.UTC(2026, 6, 1, 23, 0, i * 2)).toISOString(),
        endAt: new Date(Date.UTC(2026, 6, 1, 23, 0, i * 2 + 1)).toISOString(),
      }),
    );
    expect(
      DailyRecord.validatePayload('sleep', {
        ...baseSleep,
        sleepStages: tooMany,
      }),
    ).toBe('sleep-stages-invalid');
  });

  it('degrades corrupted stored stages to unknown (null) instead of fabricating', () => {
    expect(
      parseSleepStages({
        ...baseSleep,
        sleepStages: [{ stage: 'light', startAt: 'bad', endAt: 'worse' }],
      }),
    ).toBeNull();
  });
});
