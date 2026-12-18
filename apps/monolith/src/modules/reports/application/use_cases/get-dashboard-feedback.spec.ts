import { ReportsService } from './get-dashboard.js';
import {
  REPORT_RANGE_LAST_7_DAYS,
  type ReportDashboardQueryDto,
} from '../../application/read_models/dashboard/report-dashboard-query.js';
import type { ReportsComputationService } from '../read_models/dashboard/dashboard-computation.js';
import type { DashboardContextPort } from '../ports/dashboard.js';
import type { ReportInsightFeedbackStore } from '../ports/insight-feedback.js';

const QUERY: ReportDashboardQueryDto = { range: REPORT_RANGE_LAST_7_DAYS };

function makeCache() {
  const entries = new Map<string, unknown>();
  return {
    get: vi.fn((key: string) => Promise.resolve(entries.get(key))),
    set: vi.fn((key: string, value: unknown) => {
      entries.set(key, value);
      return Promise.resolve();
    }),
  };
}

function makeContextService() {
  return {
    build: vi.fn().mockResolvedValue({
      range: REPORT_RANGE_LAST_7_DAYS,
      startDate: new Date('2026-06-06T00:00:00.000Z'),
      endDate: new Date('2026-06-12T00:00:00.000Z'),
      generatedAt: '2026-06-12T08:00:00.000Z',
      digestEnabled: true,
      medicationSeries: [50, 100, 0, 0, 0, 0, 0],
      waterSeries: [1.5, 0, 0, 0, 0, 0, 0],
      sleepSeries: [0, 0, 0, 0, 0, 0, 0],
      mealEstimateSeries: [1, 0, 0, 0, 0, 0, 0],
      mealEstimateTrackedDays: 1,
      mealEstimateBreakdown: {
        analyzedDays: 1,
        analyzingDays: 0,
        failedDays: 0,
      },
    }),
  } as unknown as DashboardContextPort;
}

function makeComputationService() {
  return {
    compute: vi.fn().mockReturnValue({
      metrics: [],
      trends: [],
      findings: [
        {
          id: 'hydration_low',
          kind: 'hydration',
          title: 'Hydration still low',
          body: 'body',
          evidence: [],
          feedback: null,
        },
      ],
      patterns: [
        {
          id: 'sleep_trend',
          kind: 'sleep',
          title: 'Sleep trend',
          status: 'insufficient_data',
          body: 'body',
          sparkline: [0, 0, 0, 0, 0, 0, 0],
          evidence: [],
          feedback: null,
        },
      ],
    }),
  } as unknown as ReportsComputationService;
}

describe('ReportsService insight feedback overlay', () => {
  it('overlays stored feedback on findings and patterns', async () => {
    const store = {
      listFeedback: vi.fn().mockResolvedValue([
        {
          targetType: 'finding',
          targetId: 'hydration_low',
          feedback: 'useful',
          updatedAt: new Date('2026-06-12T08:00:00.000Z'),
        },
        {
          targetType: 'pattern',
          targetId: 'sleep_trend',
          feedback: 'not_applicable',
          updatedAt: new Date('2026-06-12T08:00:00.000Z'),
        },
      ]),
      recordFeedback: vi.fn(),
    } as unknown as ReportInsightFeedbackStore;
    const service = new ReportsService(
      makeContextService(),
      makeComputationService(),
      makeCache() as never,
      store,
    );

    const dashboard = await service.getDashboard('u1', QUERY, 'en');

    expect(dashboard.findings[0]?.feedback).toBe('useful');
    expect(dashboard.patterns[0]?.feedback).toBe('not_applicable');
  });

  it('overlays feedback on cached dashboards without recomputing', async () => {
    const cache = makeCache();
    const computation = makeComputationService();
    const store = {
      listFeedback: vi.fn().mockResolvedValue([
        {
          targetType: 'finding',
          targetId: 'hydration_low',
          feedback: 'not_applicable',
          updatedAt: new Date('2026-06-12T08:00:00.000Z'),
        },
      ]),
      recordFeedback: vi.fn(),
    } as unknown as ReportInsightFeedbackStore;
    const service = new ReportsService(
      makeContextService(),
      computation,
      cache as never,
      store,
    );

    await service.getDashboard('u1', QUERY, 'en');
    const cached = await service.getDashboard('u1', QUERY, 'en');

    expect(computation.compute).toHaveBeenCalledTimes(1);
    expect(cached.findings[0]?.feedback).toBe('not_applicable');
  });

  it('degrades to null feedback when the feedback store fails', async () => {
    const store = {
      listFeedback: vi.fn().mockRejectedValue(new Error('db down')),
      recordFeedback: vi.fn(),
    } as unknown as ReportInsightFeedbackStore;
    const service = new ReportsService(
      makeContextService(),
      makeComputationService(),
      makeCache() as never,
      store,
    );

    const dashboard = await service.getDashboard('u1', QUERY, 'en');

    expect(dashboard.findings[0]?.feedback).toBeNull();
    expect(dashboard.patterns[0]?.feedback).toBeNull();
  });
});
