import type { ObservedMetric } from '../../../../../common/index.js';
import { ReportsComputationService } from './dashboard-computation.js';
import type { ReportsPresenterService } from './dashboard-presenter.js';
import type { ReportDashboardFacts } from './metrics.types.js';

const observed = (
  value: number | null,
  windowStart: string,
): ObservedMetric<number> => ({
  value,
  state: value == null ? 'unknown' : 'observed',
  coverage: value == null ? 'none' : 'sufficient',
  sources: value == null ? [] : ['manual'],
  observedCount: value == null ? 0 : 1,
  expectedCount: null,
  windowStart,
  windowEnd: new Date(
    new Date(windowStart).getTime() + 86_400_000,
  ).toISOString(),
});

const baseFacts = (
  overrides: Partial<ReportDashboardFacts> = {},
): ReportDashboardFacts => ({
  range: 'last_7_days',
  startDate: new Date('2026-07-04'),
  endDate: new Date('2026-07-10'),
  generatedAt: '2026-07-10T08:00:00.000Z',
  digestEnabled: false,
  medicationSeries: [0, 0, 0, 0, 0, 0, 0],
  waterSeries: [0, 0, 0, 0, 0, 0, 0],
  sleepSeries: [0, 0, 0, 0, 0, 0, 0],
  mealEstimateSeries: [0, 0, 0, 0, 0, 0, 0],
  mealEstimateTrackedDays: 0,
  mealEstimateBreakdown: { analyzedDays: 0, analyzingDays: 0, failedDays: 0 },
  ...overrides,
});

describe('ReportsComputationService new dimensions', () => {
  let presenter: vi.Mocked<ReportsPresenterService>;
  let service: ReportsComputationService;

  beforeEach(() => {
    presenter = {
      buildFindings: vi.fn().mockReturnValue([]),
      buildPatterns: vi.fn().mockReturnValue([]),
    } as unknown as vi.Mocked<ReportsPresenterService>;
    service = new ReportsComputationService(presenter);
  });

  it('builds mood/symptom/meal/activity metrics, trends and presence', () => {
    const result = service.compute(
      baseFacts({
        startDate: new Date('2026-07-04'),
        endDate: new Date('2026-07-06'),
        moodSeries: [5, 0, 3],
        observedMoodSeries: [
          observed(5, '2026-07-04T00:00:00.000Z'),
          observed(null, '2026-07-05T00:00:00.000Z'),
          observed(3, '2026-07-06T00:00:00.000Z'),
        ],
        symptomSeries: [1, 0, 3],
        observedSymptomSeries: [
          observed(1, '2026-07-04T00:00:00.000Z'),
          observed(null, '2026-07-05T00:00:00.000Z'),
          observed(3, '2026-07-06T00:00:00.000Z'),
        ],
        mealSeries: [0, 0, 1],
        observedMealSeries: [
          observed(0, '2026-07-04T00:00:00.000Z'),
          observed(null, '2026-07-05T00:00:00.000Z'),
          observed(1, '2026-07-06T00:00:00.000Z'),
        ],
        activitySeries: [2, 0, 0],
        observedActivitySeries: [
          observed(2, '2026-07-04T00:00:00.000Z'),
          observed(null, '2026-07-05T00:00:00.000Z'),
          observed(null, '2026-07-06T00:00:00.000Z'),
        ],
      }),
      'en',
    );

    const byKind = new Map(result.metrics.map((m) => [m.kind, m]));
    expect(byKind.get('mood')).toMatchObject({
      value: '4.0',
      unit: '/5',
      status: 'good',
      observedMetric: {
        value: 4,
        state: 'observed',
        coverage: 'partial',
        sources: ['manual'],
        observedCount: 2,
        expectedCount: 3,
      },
    });
    expect(byKind.get('symptom')).toMatchObject({
      value: '2.0',
      unit: '/3',
      status: 'stable',
    });
    expect(byKind.get('meal')).toMatchObject({
      value: '0.5',
      unit: ' meals',
      status: 'needs_attention',
    });
    expect(byKind.get('activity')).toMatchObject({
      value: '2.0',
      unit: ' times',
      status: 'good',
      observedMetric: {
        coverage: 'partial',
        observedCount: 1,
        expectedCount: 3,
      },
    });

    const moodTrend = result.trends.find((trend) => trend.kind === 'mood');
    expect(moodTrend).toMatchObject({
      unit: '/5',
      currentValue: '4.0',
      values: [5, 3],
    });
    expect(moodTrend?.presence).toEqual([
      { date: '2026-07-04', recorded: true },
      { date: '2026-07-05', recorded: false },
      { date: '2026-07-06', recorded: true },
    ]);

    const mealTrend = result.trends.find((trend) => trend.kind === 'meal');
    // Explicit zero meal-analysis count stays in values; the gap day does not.
    expect(mealTrend?.values).toEqual([0, 1]);
    expect(mealTrend?.observedMetric).toMatchObject({
      state: 'observed',
      observedCount: 2,
      expectedCount: 3,
      coverage: 'partial',
    });
  });

  it('uses observed-only sleep values and presence when observed series exists', () => {
    const result = service.compute(
      baseFacts({
        sleepSeries: [7, 0, 0, 0, 0, 0, 0],
        observedSleepSeries: [
          observed(7, '2026-07-04T00:00:00.000Z'),
          observed(null, '2026-07-05T00:00:00.000Z'),
        ],
      }),
      'en',
    );

    const sleepTrend = result.trends.find((trend) => trend.kind === 'sleep');
    expect(sleepTrend?.values).toEqual([7]);
    expect(sleepTrend?.presence).toEqual([
      { date: '2026-07-04', recorded: true },
      { date: '2026-07-05', recorded: false },
    ]);
    expect(sleepTrend?.observedMetric).toMatchObject({
      state: 'observed',
      observedCount: 1,
      expectedCount: 2,
      coverage: 'partial',
    });
  });

  it('passes day-aligned evidence references to the presenter', () => {
    service.compute(
      baseFacts({
        startDate: new Date('2026-07-04'),
        endDate: new Date('2026-07-04'),
        waterSeries: [0],
        observedWaterSeries: [observed(0, '2026-07-04T00:00:00.000Z')],
        recordIdsByDate: { water: { '2026-07-04': ['rec-water-1'] } },
      }),
      'en',
    );

    expect(presenter.buildFindings).toHaveBeenCalledWith(
      expect.objectContaining({
        waterDays: [
          {
            date: '2026-07-04',
            value: 0,
            evidence: [
              {
                kind: 'water',
                date: '2026-07-04',
                recordId: 'rec-water-1',
              },
            ],
          },
        ],
      }),
      'en',
    );
    expect(presenter.buildPatterns).toHaveBeenCalledWith(
      expect.objectContaining({
        waterDays: expect.any(Array),
      }),
      'en',
    );
  });
});
