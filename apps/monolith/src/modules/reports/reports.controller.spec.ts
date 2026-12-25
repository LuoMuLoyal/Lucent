import { Test, type TestingModule } from '@nestjs/testing';
import type { FastifyReply } from 'fastify';
import { I18nService } from 'nestjs-i18n';
import {
  SseConnectionRegistry,
  SseProblemDetailsMapper,
} from '../../common/index.js';
import {
  REPORT_RANGE_CUSTOM,
  REPORT_RANGE_LAST_30_DAYS,
  REPORT_RANGE_LAST_7_DAYS,
} from './application/read_models/dashboard/report-dashboard-query.js';

import type { ReportDashboardDataDto } from './application/read_models/dashboard/report-dashboard-response.js';

import type { ReportSummaryDataDto } from './application/read_models/report-summary-response.js';
import { ReportsAiSummaryService } from './application/use_cases/generate-report-summary.js';
import { ReportSummaryQueueService } from './adapters/queue/summary.js';
import { ReportsController } from './adapters/http/controllers/reports.controller.js';
import { ReportsService } from './application/use_cases/get-dashboard.js';
import { RecordInsightFeedbackUseCase } from './application/use_cases/record-insight-feedback.js';

describe('ReportsController', () => {
  let controller: ReportsController;
  let service: vi.Mocked<ReportsService>;
  let digestService: vi.Mocked<ReportsAiSummaryService>;
  let insightFeedbackUseCase: vi.Mocked<RecordInsightFeedbackUseCase>;
  let sseRegistry: SseConnectionRegistry;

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
        {
          provide: ReportsAiSummaryService,
          useValue: {
            generate: vi.fn(),
            generateStream: vi.fn(),
          },
        },
        {
          provide: ReportSummaryQueueService,
          useValue: {
            isConfigured: false,
            enqueue: vi.fn(),
            getStatus: vi.fn(),
          },
        },
        {
          provide: SseConnectionRegistry,
          useValue: {
            register: vi.fn(),
            unregister: vi.fn(),
            closeAll: vi.fn(),
          },
        },
        {
          provide: SseProblemDetailsMapper,
          useValue: {
            build: vi.fn().mockReturnValue({
              type: 'https://api.lumos.example/problems/internal-error',
              title: 'Internal server error',
              detail: 'Internal server error',
              code: 'INTERNAL_ERROR',
              retryable: false,
              status: 'server_error',
            }),
          },
        },
        {
          provide: I18nService,
          useValue: {
            t: vi.fn((key: string) => key),
          },
        },
      ],
    }).compile();

    controller = module.get(ReportsController);
    service = module.get(ReportsService);
    digestService = module.get(ReportsAiSummaryService);
    insightFeedbackUseCase = module.get(RecordInsightFeedbackUseCase);
    sseRegistry = module.get(SseConnectionRegistry);
  });

  // ── getDashboard ──────────────────────────────────────────────────────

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

  // ── generateSummary ───────────────────────────────────────────────────

  it('should return the report summary resource', async () => {
    const summary = makeSummary();
    digestService.generate.mockResolvedValue(summary);

    expect(
      await controller.generateSummary(
        { sub: 'u1', email: 'a@b.c', status: 'active' },
        { range: REPORT_RANGE_LAST_30_DAYS },
        'zh-CN',
      ),
    ).toEqual(summary);
    expect(digestService.generate).toHaveBeenCalledWith(
      'u1',
      {
        range: REPORT_RANGE_LAST_30_DAYS,
      },
      'zh-CN',
    );
  });

  // ── generateSummaryStream ─────────────────────────────────────────────

  it('writes SSE events for summary, result, and done on success', async () => {
    const summaryResult = makeSummary();
    digestService.generateStream.mockImplementation(
      async (_userId, _dto, _lang, onSummary) => {
        await onSummary({ summary: 'partial text' });
        return summaryResult;
      },
    );

    const events: Array<{ event: string; data: unknown }> = [];
    // 带上真实头：裸 socket 的 `writeHead` 必须收到插件注册的头（CORS 等），
    // 否则浏览器客户端会直接断开流。
    const reply = makeMockReply(events, {
      'access-control-allow-origin': 'http://localhost:9100',
    });

    await controller.generateSummaryStream(
      { sub: 'u1', email: 'a@b.c', status: 'active' },
      { range: REPORT_RANGE_LAST_30_DAYS },
      'zh-CN',
      reply,
    );

    const eventTypes = events.map((e) => e.event);
    expect(eventTypes).toContain('summary');
    expect(eventTypes).toContain('result');
    expect(eventTypes).toContain('done');

    expect(vi.mocked(reply.raw.writeHead)).toHaveBeenCalledWith(
      200,
      expect.objectContaining({
        'access-control-allow-origin': 'http://localhost:9100',
        'Content-Type': 'text/event-stream; charset=utf-8',
      }),
    );

    const summaryEvent = events.find((e) => e.event === 'summary')!;
    expect(summaryEvent.data).toEqual({ summary: 'partial text' });

    const resultEvent = events.find((e) => e.event === 'result')!;
    expect(resultEvent.data).toEqual(summaryResult);

    expect(reply.raw.end).toHaveBeenCalled();
    expect(sseRegistry.register).toHaveBeenCalledWith(reply.raw, 'zh-CN');
    expect(sseRegistry.unregister).toHaveBeenCalledWith(reply.raw);
  });

  it('writes SSE error event when service throws', async () => {
    digestService.generateStream.mockRejectedValue(new Error('LLM down'));

    const events: Array<{ event: string; data: unknown }> = [];
    const reply = makeMockReply(events);

    await controller.generateSummaryStream(
      { sub: 'u1', email: 'a@b.c', status: 'active' },
      { range: REPORT_RANGE_LAST_30_DAYS },
      'zh-CN',
      reply,
    );

    const errorEvent = events.find((e) => e.event === 'error')!;
    expect(errorEvent).toBeDefined();
    expect(errorEvent.data).toEqual({
      type: 'https://api.lumos.example/problems/internal-error',
      title: 'Internal server error',
      detail: 'Internal server error',
      code: 'INTERNAL_ERROR',
      retryable: false,
      status: 'server_error',
    });
    expect(reply.raw.end).toHaveBeenCalled();
  });
});

// ── Helpers ──────────────────────────────────────────────────────────────

function makeMockReply(
  events: Array<{ event: string; data: unknown }>,
  headers: Record<string, string> = {},
): FastifyReply {
  let buffer = '';
  const raw = {
    writeHead: vi.fn(),
    write: vi.fn((chunk: string) => {
      buffer += chunk;
      // SSE events are separated by \n\n
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        const eventMatch = part.match(/event: (\w+)/);
        const dataMatch = part.match(/data: (.+)/);
        if (eventMatch && dataMatch) {
          events.push({
            event: eventMatch[1]!,
            data: JSON.parse(dataMatch[1]!),
          });
        }
      }
    }),
    end: vi.fn(),
  };
  const reply = {
    raw,
    send: vi.fn(),
    // Headers Fastify registered but has not applied yet (e.g. CORS); the raw
    // SSE head write forwards them explicitly.
    getHeaders: () => headers,
  };
  return reply as unknown as FastifyReply;
}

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

function makeSummary(
  overrides: Partial<ReportSummaryDataDto> = {},
): ReportSummaryDataDto {
  return {
    range: REPORT_RANGE_LAST_30_DAYS,
    startDate: '2026-05-14',
    endDate: '2026-06-12',
    generatedAt: '2026-06-12T08:00:00.000Z',
    summary: '本月记录已更新。',
    coverage: {
      medication: { trackedDays: 25, totalDays: 30 },
      water: { trackedDays: 20, totalDays: 30 },
      sleep: { trackedDays: 0, totalDays: 30 },
    },
    observedPattern: {
      kind: 'medication',
      text: '本月用药节奏整体稳定。',
      source: 'reminder_plan',
    },
    lowRiskAction: {
      label: '查看报告',
      text: '继续记录日常饮水量。',
    },
    disclaimer: '仅基于近 30 天已记录数据，不构成诊断或治疗建议。',
    ...overrides,
  };
}
