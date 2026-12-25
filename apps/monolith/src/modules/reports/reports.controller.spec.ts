import { Test, type TestingModule } from '@nestjs/testing';
import {
  REPORT_RANGE_CUSTOM,
  REPORT_RANGE_LAST_7_DAYS,
} from './application/read_models/dashboard/report-dashboard-query.js';

import type { ReportDashboardDataDto } from './application/read_models/dashboard/report-dashboard-response.js';

import { ReportsController } from './adapters/http/controllers/reports.controller.js';
import { ReportsService } from './application/use_cases/get-dashboard.js';
import { RecordInsightFeedbackUseCase } from './application/use_cases/record-insight-feedback.js';

describe('ReportsController', () => {
  let controller: ReportsController;
  let service: vi.Mocked<ReportsService>;
  let insightFeedbackUseCase: vi.Mocked<RecordInsightFeedbackUseCase>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [
        {
          provide: ReportsService,
          useValue: {
            getDashboard: vi.fn(),
          },
        },
        {
          provide: RecordInsightFeedbackUseCase,
          useValue: {
            record: vi.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get(ReportsController);
    service = module.get(ReportsService);
    insightFeedbackUseCase = module.get(RecordInsightFeedbackUseCase);
  });

  it('should return the report dashboard resource', async () => {
    const dashboard = makeDashboard();
    service.getDashboard.mockResolvedValue(dashboard);

    expect(
      await controller.getDashboard(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        { range: REPORT_RANGE_LAST_7_DAYS },
        'en',
      ),
    ).toEqual(dashboard);
    expect(service.getDashboard).toHaveBeenCalledWith(
      'u1',
      { range: REPORT_RANGE_LAST_7_DAYS },
      'en',
    );
  });

  it('submits report insight feedback through the use case', async () => {
    const response = {
      targetType: 'finding' as const,
      targetId: 'hydration_low',
      feedback: 'useful' as const,
      updatedAt: '2026-06-12T08:00:00.000Z',
    };
    insightFeedbackUseCase.record.mockResolvedValue(response);

    const result = await controller.submitInsightFeedback(
      { sub: 'u1', email: 'a@b.c', status: 'active' },
      {
        targetType: 'finding',
        targetId: 'hydration_low',
        feedback: 'useful',
      },
    );

    expect(result).toEqual(response);
    expect(insightFeedbackUseCase.record).toHaveBeenCalledWith('u1', {
      targetType: 'finding',
      targetId: 'hydration_low',
      feedback: 'useful',
    });
  });

  it('should pass custom range dates to dashboard service', async () => {
    const dashboard = makeDashboard({
      range: REPORT_RANGE_CUSTOM,
      startDate: '2026-06-01',
      endDate: '2026-06-10',
    });
    service.getDashboard.mockResolvedValue(dashboard);

    expect(
      await controller.getDashboard(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        {
          range: REPORT_RANGE_CUSTOM,
          startDate: '2026-06-01',
          endDate: '2026-06-10',
        },
        'en',
      ),
    ).toEqual(dashboard);
    expect(service.getDashboard).toHaveBeenCalledWith(
      'u1',
      {
        range: REPORT_RANGE_CUSTOM,
        startDate: '2026-06-01',
        endDate: '2026-06-10',
      },
      'en',
    );
  });
});

function makeDashboard(
  overrides: Partial<ReportDashboardDataDto> = {},
): ReportDashboardDataDto {
  return {
    range: REPORT_RANGE_LAST_7_DAYS,
    startDate: '2026-06-06',
    endDate: '2026-06-12',
    generatedAt: '2026-06-12T00:00:00.000Z',
    metrics: [],
    trends: [],
    findings: [],
    patterns: [],
    digestEnabled: false,
    ...overrides,
  };
}
