import { TRAIL_MAX_POINTS, normalizeTrailPoints } from './trail.js';

const p1 = {
  lat: 39.9042,
  lng: 116.4074,
  timestamp: '2026-06-04T08:00:00.000Z',
  altitudeM: 45.2,
  speedMps: 2.8,
};
const p2 = {
  lat: 39.905,
  lng: 116.408,
  timestamp: '2026-06-04T08:01:00.000Z',
};

describe('trail points', () => {
  it('normalizes valid points, filling optional fields and ISO timestamps', () => {
    const result = normalizeTrailPoints([
      { ...p1, timestamp: '2026-06-04T16:00:00+08:00' },
      p2,
    ]);

    expect(result).toEqual({
      ok: true,
      points: [
        {
          lat: 39.9042,
          lng: 116.4074,
          timestamp: '2026-06-04T08:00:00.000Z',
          altitudeM: 45.2,
          speedMps: 2.8,
        },
        {
          lat: 39.905,
          lng: 116.408,
          timestamp: '2026-06-04T08:01:00.000Z',
          altitudeM: null,
          speedMps: null,
        },
      ],
    });
  });

  it('rejects missing, empty and oversized point arrays', () => {
    expect(normalizeTrailPoints(undefined)).toEqual({
      ok: false,
      problem: 'trail-points-required',
    });
    expect(normalizeTrailPoints([])).toEqual({
      ok: false,
      problem: 'trail-points-empty',
    });
    const tooMany = Array.from({ length: TRAIL_MAX_POINTS + 1 }, () => p1);
    expect(normalizeTrailPoints(tooMany)).toEqual({
      ok: false,
      problem: 'trail-points-too-many',
    });
  });

  it('rejects invalid coordinates, timestamps and optional values', () => {
    expect(normalizeTrailPoints([{ ...p1, lat: 91 }]).ok).toBe(false);
    expect(normalizeTrailPoints([{ ...p1, lng: -181 }]).ok).toBe(false);
    expect(normalizeTrailPoints([{ ...p1, timestamp: 'not-a-date' }]).ok).toBe(
      false,
    );
    expect(normalizeTrailPoints([{ ...p1, altitudeM: 20_000 }]).ok).toBe(false);
    expect(normalizeTrailPoints([{ ...p1, speedMps: -1 }]).ok).toBe(false);
  });

  it('rejects timestamps going backwards, allows equal timestamps', () => {
    expect(normalizeTrailPoints([p2, p1]).ok).toBe(false);
    expect(
      normalizeTrailPoints([p1, { ...p2, timestamp: p1.timestamp }]).ok,
    ).toBe(true);
  });
});
