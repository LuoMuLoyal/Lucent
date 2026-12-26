import type { DeepMocked } from '../../../../../../common/types/deep-mocked.js';
import { okAsync } from '../../../../../../common/result/index.js';
import type { PrismaService } from '../../../../../../prisma/index.js';
import type { HistoricalAiSummaryService } from '../../../../application/use_cases/summaries.js';
import type { UserContextService } from '../../../../../context/index.js';
import type { IMedicineReminderReader } from '../../../../application/ports/readers.js';
import type { UserSettingsService } from '../../../../../settings/index.js';
import type { AssistantToolRecordQueryService } from '../records/query.service.js';
import type { AssistantToolExecutionContext } from '../../../../application/ports/assistant.js';
import { AssistantToolReadService } from './read.service.js';

const mockContext: AssistantToolExecutionContext = {
  userId: 'user-1',
  locale: 'zh-CN',
  userMessage: '我今天的记录',
  enabledContextSources: ['daily_records', 'sleep_records'],
  memoryEnabled: false,
};

const mockContextNoSleep: AssistantToolExecutionContext = {
  ...mockContext,
  enabledContextSources: ['daily_records'],
};

describe('AssistantToolReadService', () => {
  let service: AssistantToolReadService;
  let prisma: DeepMocked<PrismaService>;
  let digest: vi.Mocked<HistoricalAiSummaryService>;
  let context: vi.Mocked<UserContextService>;
  let reminders: vi.Mocked<IMedicineReminderReader>;
  let userSettings: vi.Mocked<UserSettingsService>;
  let recordQuery: vi.Mocked<AssistantToolRecordQueryService>;

  let userCollection: {
    where: vi.Mock;
    select: vi.Mock;
    firstOrThrow: vi.Mock;
  };

  beforeEach(() => {
    userCollection = {
      where: vi.fn(),
      select: vi.fn(),
      firstOrThrow: vi.fn(),
    };
    userCollection.where.mockReturnValue(userCollection);
    userCollection.select.mockReturnValue(userCollection);
    prisma = {
      orm: { User: userCollection },
    } as unknown as DeepMocked<PrismaService>;

    digest = {
      getLatestTodaySummaryByDate: vi.fn(),
      getLatestReportSummaryByRange: vi.fn(),
      listRecentTodaySummaries: vi.fn(),
      listRecentReportSummaries: vi.fn(),
    } as unknown as vi.Mocked<HistoricalAiSummaryService>;

    context = {
      getForUser: vi.fn(),
    } as unknown as vi.Mocked<UserContextService>;

    reminders = {
      list: vi.fn(),
    } as unknown as vi.Mocked<IMedicineReminderReader>;

    userSettings = {
      getSettings: vi.fn(),
    } as unknown as vi.Mocked<UserSettingsService>;

    recordQuery = {
      listToolRecords: vi.fn(),
      resolveSingleDate: vi.fn(),
      findTargetDailyRecordForMutation: vi.fn(),
      buildMealAnalysisDigest: vi.fn(),
    } as unknown as vi.Mocked<AssistantToolRecordQueryService>;

    service = new AssistantToolReadService(
      prisma,
      digest,
      context,
      reminders,
      userSettings,
      recordQuery,
    );
  });

  describe('canReadSleep', () => {
    it('returns true when sleep_records is in enabledContextSources', () => {
      expect(service.canReadSleep(mockContext)).toBe(true);
    });

    it('returns false when sleep_records is not in enabledContextSources', () => {
      expect(service.canReadSleep(mockContextNoSleep)).toBe(false);
    });
  });

  describe('getTodayRecords', () => {
    it('returns today records with sleep included', async () => {
      const records = [
        { id: 'r1', kind: 'water', occurredAt: '2026-07-10T08:00:00.000Z' },
      ];
      recordQuery.listToolRecords.mockResolvedValue(records as never);

      const result = await service.getTodayRecords(mockContext);

      expect(result.source.tool).toBe('get_today_records');
      expect(result.result).toHaveProperty('total', 1);
      expect(result.coverage.status).toBe('complete');
      expect(result.confidence.level).toBe('high');
    });

    it('returns empty coverage when no records', async () => {
      recordQuery.listToolRecords.mockResolvedValue([]);

      const result = await service.getTodayRecords(mockContext);

      expect(result.coverage.status).toBe('empty');
      expect(result.result).toHaveProperty('total', 0);
    });
  });

  describe('getRecordsByDate', () => {
    it('resolves date and returns records', async () => {
      recordQuery.listToolRecords.mockResolvedValue([]);

      const result = await service.getRecordsByDate({
        ...mockContext,
        userMessage: '2026-07-09的记录',
      });

      expect(result.source.tool).toBe('get_records_by_date');
      expect(result.query).toHaveProperty('date');
    });
  });

  describe('getRecordsByRange', () => {
    it('returns range records with days array', async () => {
      recordQuery.listToolRecords.mockResolvedValue([]);

      const result = await service.getRecordsByRange({
        ...mockContext,
        userMessage: '最近7天的记录',
      });

      expect(result.source.tool).toBe('get_records_by_range');
      expect(result.result).toHaveProperty('days');
      expect(result.result).toHaveProperty('total');
    });
  });

  describe('getTodaySummaryByDate', () => {
    it('returns found summary', async () => {
      recordQuery.resolveSingleDate.mockReturnValue({
        date: '2026-07-10',
        matchedBy: ['fallback'],
        ambiguities: [],
      });
      digest.getLatestTodaySummaryByDate.mockResolvedValue({
        date: '2026-07-10',
        generatedAt: '2026-07-10T08:00:00.000Z',
        summary: 'Summary',
        bullets: [],
        actionLabel: 'Act',
        action: '/go',
        confidenceNote: 'high',
      });

      const result = await service.getTodaySummaryByDate(mockContext);

      expect(result.source.tool).toBe('get_today_summary');
      expect(result.result).toHaveProperty('found', true);
      expect(result.coverage.status).toBe('complete');
    });

    it('returns empty coverage when no summary', async () => {
      recordQuery.resolveSingleDate.mockReturnValue({
        date: '2026-07-10',
        matchedBy: ['fallback'],
        ambiguities: [],
      });
      digest.getLatestTodaySummaryByDate.mockResolvedValue(null);

      const result = await service.getTodaySummaryByDate(mockContext);

      expect(result.result).toHaveProperty('found', false);
      expect(result.coverage.status).toBe('empty');
    });
  });

  describe('getReportSummaryByRange', () => {
    it('returns found report summary with rangeKey', async () => {
      digest.getLatestReportSummaryByRange.mockResolvedValue({
        rangeKey: 'last_7_days',
        startDate: '2026-07-04',
        endDate: '2026-07-10',
        generatedAt: '2026-07-10T08:00:00.000Z',
        summary: 'Report summary',
        bullets: [],
        actionLabel: 'View',
        action: '/report',
        confidenceNote: 'medium',
      });

      const result = await service.getReportSummaryByRange({
        ...mockContext,
        userMessage: '最近7天的报告摘要',
      });

      expect(result.source.tool).toBe('get_report_summary');
      expect(result.result).toHaveProperty('found', true);
    });

    it('returns not found when no summary', async () => {
      digest.getLatestReportSummaryByRange.mockResolvedValue(null);

      const result = await service.getReportSummaryByRange({
        ...mockContext,
        userMessage: 'custom range 2026-07-01 to 2026-07-10',
      });

      expect(result.result).toHaveProperty('found', false);
    });
  });

  describe('getRecentTodaySummaries', () => {
    it('returns list of recent summaries', async () => {
      digest.listRecentTodaySummaries.mockResolvedValue([
        {
          date: '2026-07-10',
          generatedAt: '2026-07-10T08:00:00.000Z',
          summary: 'S1',
          bullets: [],
          actionLabel: 'A',
          action: '/a',
          confidenceNote: 'high',
        },
      ]);

      const result = await service.getRecentTodaySummaries(mockContext);

      expect(result.source.tool).toBe('get_today_summaries');
      expect(result.result).toHaveProperty('total', 1);
      expect(result.coverage.status).toBe('complete');
    });

    it('returns empty coverage when no summaries', async () => {
      digest.listRecentTodaySummaries.mockResolvedValue([]);

      const result = await service.getRecentTodaySummaries(mockContext);

      expect(result.coverage.status).toBe('empty');
    });
  });

  describe('getRecentReportSummaries', () => {
    it('returns list of recent report summaries', async () => {
      digest.listRecentReportSummaries.mockResolvedValue([]);

      const result = await service.getRecentReportSummaries(mockContext);

      expect(result.source.tool).toBe('get_report_summaries');
      expect(result.coverage.status).toBe('empty');
    });
  });

  describe('getUserProfile', () => {
    it('returns profile data', async () => {
      userCollection.firstOrThrow.mockResolvedValue({ nickname: 'TestUser' });
      context.getForUser.mockReturnValue(
        okAsync({
          profile: {
            sexAtBirth: 'male',
            birthDate: '1990-01-01',
            heightCm: 175,
            activityLevel: 'moderatelyActive',
            dietaryPreferences: ['vegetarian'],
          },
          summary: { age: 36 },
          allergies: [
            { label: 'Penicillin', isActive: true },
            { label: 'Pollen', isActive: false },
          ],
          currentMedicines: [],
        }) as never,
      );

      const result = await service.getUserProfile(mockContext);

      expect(result.source.tool).toBe('get_user_profile');
      expect(result.result).toHaveProperty('profile');
      const profile = (
        result.result as { profile: { nickname: string; allergies: string[] } }
      ).profile;
      expect(profile.nickname).toBe('TestUser');
      expect(profile.allergies).toEqual(['Penicillin']);
    });
  });

  describe('getUserSettings', () => {
    it('returns assistant-related settings', async () => {
      userSettings.getSettings.mockResolvedValue({
        digestEnabled: true,
        dataSharingConsent: true,
        assistantEnabled: true,
        assistantMemoryEnabled: false,
        assistantContext: {
          healthProfile: true,
          records: true,
          sleepRecords: false,
          currentMedicines: false,
        },
      } as never);

      const result = await service.getUserSettings(mockContext);

      expect(result.source.tool).toBe('get_user_settings');
      expect(result.result).toHaveProperty('settings');
    });
  });

  describe('getCurrentMedicines', () => {
    it('returns current medicines with reminder frequency', async () => {
      context.getForUser.mockReturnValue(
        okAsync({
          profile: {},
          summary: {},
          allergies: [],
          currentMedicines: [
            {
              id: 'med-1',
              displayName: 'Ibuprofen',
              doseText: '200mg',
              route: 'oral',
              startedAt: '2026-01-01',
              note: null,
              isCurrent: true,
            },
          ],
        }) as never,
      );
      reminders.list.mockResolvedValue({
        items: [
          {
            id: 'rm-1',
            currentMedicineId: 'med-1',
            isActive: true,
            scheduledHour: 8,
            scheduledMinute: 0,
          } as never,
        ],
      });

      const result = await service.getCurrentMedicines(mockContext);

      expect(result.source.tool).toBe('get_medicines');
      const res = result.result as { medicines: unknown[]; total: number };
      expect(res.medicines).toHaveLength(1);
      expect(res.total).toBe(1);
    });

    it('returns empty when no current medicines', async () => {
      context.getForUser.mockReturnValue(
        okAsync({
          profile: {},
          summary: {},
          allergies: [],
          currentMedicines: [],
        }) as never,
      );
      reminders.list.mockResolvedValue({ items: [] });

      const result = await service.getCurrentMedicines(mockContext);

      expect(result.coverage.status).toBe('empty');
    });
  });

  describe('getSleepSummaryByRange', () => {
    it('returns sleep entries with averages', async () => {
      recordQuery.listToolRecords.mockResolvedValue([
        {
          id: 'sleep-1',
          kind: 'sleep',
          occurredAt: '2026-07-09',
          payload: { durationMinutes: 420, quality: 'good' },
        } as never,
      ]);

      const result = await service.getSleepSummaryByRange({
        ...mockContext,
        userMessage: '最近3天的睡眠',
      });

      expect(result.source.tool).toBe('get_sleep_summary');
      expect(result.result).toHaveProperty('entries');
    });

    it('returns empty coverage when no sleep data', async () => {
      recordQuery.listToolRecords.mockResolvedValue([]);

      const result = await service.getSleepSummaryByRange({
        ...mockContext,
        userMessage: '最近3天的睡眠',
      });

      expect(result.coverage.status).toBe('empty');
    });
  });

  describe('getMealAnalysisDigest', () => {
    const digest = {
      startDate: '2026-07-04',
      endDate: '2026-07-10',
      windowDays: 7,
      limit: 20,
      requestedDays: null,
      requestedLimit: null,
      daysCapped: false,
      limitCapped: false,
      analyzedMealCount: 1,
      meals: [
        {
          date: '2026-07-09',
          occurredTime: '12:30',
          title: '午饭',
          headline: '油炸偏多',
          calorieRange: {
            min: 520,
            max: 780,
            unit: 'kcal' as const,
            bucket: 'medium',
          },
          items: [
            {
              rank: 1,
              kind: 'fried',
              polarity: 'watch',
              headline: '油炸偏多',
              detail: '午饭油炸食品摄入偏多',
            },
          ],
          dishes: ['红烧肉'],
        },
      ],
    };

    it('passes the model-supplied window through and reports the resolved range', async () => {
      recordQuery.buildMealAnalysisDigest.mockResolvedValue(digest);

      const result = await service.getMealAnalysisDigest({
        ...mockContext,
        toolArgs: { days: 7, limit: 20 },
      });

      expect(recordQuery.buildMealAnalysisDigest).toHaveBeenCalledWith(
        'user-1',
        { days: 7, limit: 20 },
      );
      expect(result.source.tool).toBe('get_meal_digest');
      expect(result.coverage).toEqual({ status: 'complete', reason: null });
      expect(result.ambiguities).toEqual([]);
      expect(result.timeRange).toMatchObject({
        startDate: '2026-07-04',
        endDate: '2026-07-10',
      });
      expect(result.result).toMatchObject({
        total: 1,
        analyzedMealCount: 1,
      });
    });

    it('reports server caps as ambiguities without failing the read', async () => {
      recordQuery.buildMealAnalysisDigest.mockResolvedValue({
        ...digest,
        windowDays: 15,
        requestedDays: 30,
        daysCapped: true,
        limit: 20,
        requestedLimit: 99,
        limitCapped: true,
        analyzedMealCount: 40,
      });

      const result = await service.getMealAnalysisDigest({
        ...mockContext,
        toolArgs: { days: 30, limit: 99 },
      });

      expect(result.coverage.status).toBe('partial');
      expect(result.ambiguities).toHaveLength(2);
      expect(result.confidence.level).toBe('medium');
    });

    it('does not claim a requested limit the model never passed', async () => {
      // limitCapped 只是「窗口内已分析餐食多于单次返回上限」，与模型是否传了
      // limit 无关。此前这里回落成 digest.limit，于是未传 limit 时会渲染出
      // 「Requested 20 meals, but the digest returns at most 20 …」这种自相矛盾的句子。
      recordQuery.buildMealAnalysisDigest.mockResolvedValue({
        ...digest,
        limit: 20,
        requestedLimit: null,
        limitCapped: true,
        analyzedMealCount: 40,
      });

      const result = await service.getMealAnalysisDigest({
        ...mockContext,
        toolArgs: {},
      });

      expect(result.ambiguities).toHaveLength(1);
      const [message] = result.ambiguities;
      expect(message).not.toContain('Requested');
      expect(message).toContain('20');
    });

    it('still names the requested limit when the model did pass one', async () => {
      recordQuery.buildMealAnalysisDigest.mockResolvedValue({
        ...digest,
        limit: 20,
        requestedLimit: 99,
        limitCapped: true,
        analyzedMealCount: 40,
      });

      const result = await service.getMealAnalysisDigest({
        ...mockContext,
        toolArgs: { limit: 99 },
      });

      expect(result.ambiguities).toHaveLength(1);
      expect(result.ambiguities[0]).toContain('Requested 99');
      expect(result.ambiguities[0]).toContain('20');
    });

    it('returns empty coverage when no meal has a finished analysis', async () => {
      recordQuery.buildMealAnalysisDigest.mockResolvedValue({
        ...digest,
        analyzedMealCount: 0,
        meals: [],
      });

      const result = await service.getMealAnalysisDigest(mockContext);

      expect(result.coverage.status).toBe('empty');
      expect(result.result).toHaveProperty('total', 0);
    });
  });
});
