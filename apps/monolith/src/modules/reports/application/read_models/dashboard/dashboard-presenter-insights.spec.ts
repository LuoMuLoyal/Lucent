import type { I18nService } from 'nestjs-i18n';
import { ReportsPresenterService } from './dashboard-presenter.js';

const i18n = {
  t: vi.fn((key: string) => key),
} as unknown as I18nService;

describe('ReportsPresenterService insight evidence and ids', () => {
  const service = new ReportsPresenterService(i18n);

  it('adds evidence references, stable ids and null feedback to findings', () => {
    const findings = service.buildFindings(
      {
        range: 'last_7_days',
        medicationSeries: [90, 90, 90, 90, 90],
        waterSeries: [1, 1, 1, 1],
        sleepStatus: 'insufficient_data',
        medicationDays: [
          {
            date: '2026-06-06',
            value: 90,
            evidence: [
              {
                kind: 'medication',
                date: '2026-06-06',
                recordId: null,
              },
            ],
          },
        ],
        waterDays: [
          {
            date: '2026-06-06',
            value: 1,
            evidence: [
              {
                kind: 'water',
                date: '2026-06-06',
                recordId: 'rec-water-1',
              },
            ],
          },
        ],
        sleepDays: [],
      },
      'en',
    );

    expect(findings.map((finding) => finding.id)).toEqual([
      'hydration_low',
      'medication_stable',
      'sleep_insufficient',
    ]);
    expect(findings[0]).toMatchObject({
      evidence: [
        {
          kind: 'water',
          date: '2026-06-06',
          recordId: 'rec-water-1',
        },
      ],
      feedback: null,
    });
    expect(findings[1]).toMatchObject({
      evidence: [
        {
          kind: 'medication',
          date: '2026-06-06',
          recordId: null,
        },
      ],
      feedback: null,
    });
    expect(findings[2]?.evidence).toEqual([]);
    expect(findings[2]?.feedback).toBeNull();
  });

  it('adds stable ids, evidence and null feedback to patterns', () => {
    const patterns = service.buildPatterns(
      {
        range: 'last_7_days',
        medicationSeries: [90, 90, 90, 90, 90],
        waterSeries: [2, 2, 2, 2],
        sleepSeries: [7, 7, 7, 7],
        medicationDays: [
          {
            date: '2026-06-06',
            value: 90,
            evidence: [
              {
                kind: 'medication',
                date: '2026-06-06',
                recordId: null,
              },
            ],
          },
        ],
        waterDays: [
          {
            date: '2026-06-06',
            value: 2,
            evidence: [
              {
                kind: 'water',
                date: '2026-06-06',
                recordId: 'rec-water-1',
              },
            ],
          },
        ],
        sleepDays: [
          {
            date: '2026-06-06',
            value: 7,
            evidence: [
              {
                kind: 'sleep',
                date: '2026-06-06',
                recordId: 'rec-sleep-1',
              },
            ],
          },
        ],
      },
      'en',
    );

    expect(patterns.map((pattern) => pattern.id)).toEqual([
      'medication_adherence',
      'hydration_trend',
      'sleep_trend',
    ]);
    expect(patterns.every((pattern) => pattern.feedback === null)).toBe(true);
    expect(patterns[0]?.evidence).toEqual([
      { kind: 'medication', date: '2026-06-06', recordId: null },
    ]);
    expect(patterns[1]?.evidence).toEqual([
      { kind: 'water', date: '2026-06-06', recordId: 'rec-water-1' },
    ]);
    expect(patterns[2]?.evidence).toEqual([
      { kind: 'sleep', date: '2026-06-06', recordId: 'rec-sleep-1' },
    ]);
  });
});
