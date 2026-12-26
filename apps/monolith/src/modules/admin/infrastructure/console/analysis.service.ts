import { Inject, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import { resolveLocale } from '../../../../common/index.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import { AnalysisService } from '../../../analysis/application/use_cases/generate-analysis.js';
import type { GenerateTodayAnalysisDto } from '../../../analysis/application/use_cases/generate-analysis-command.js';
import { AnalysisQueueService } from '../../../analysis/adapters/queue/analysis.js';
import {
  ANALYSIS_MATERIALIZATION,
  type AnalysisMaterialization,
} from '../../../analysis/application/ports/materialization.js';

/**
 * Admin-initiated Today-analysis refresh for one user.
 *
 * The admin surface does not invent its own analysis path: it mirrors the
 * user-facing manual refresh (materialization cooldown, pending source
 * version, queue when configured, synchronous fallback) and then records an
 * audit entry. All budget/cooldown rules remain enforced by the owner.
 */
@Injectable()
export class AdminAnalysisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analysisService: AnalysisService,
    private readonly analysisQueue: AnalysisQueueService,
    private readonly auditLog: AuditLogService,
    @Optional()
    @Inject(ANALYSIS_MATERIALIZATION)
    private readonly materializationStore?: AnalysisMaterialization,
  ) {}

  async refresh(
    actorUserId: string,
    userId: string,
    dto: GenerateTodayAnalysisDto,
  ): Promise<unknown> {
    const user = await this.prisma.orm.User.where({
      id: userId,
      deletedAt: null,
    })
      .select('id')
      .include('profile', (profile) => profile.select('locale'))
      .first();
    if (user == null) return null;

    const language = resolveLocale(user.profile?.locale ?? undefined);
    const date = await this.analysisService.resolveDate(userId, dto.date);
    const store = this.materializationStore;

    let result: unknown;
    if (store == null) {
      result = await this.analysisService.generate(userId, dto, language);
    } else {
      const current = await store.readStatus(userId, date);
      if (store.isRefreshCoolingDown(current)) {
        result = await this.analysisService.readCurrent(
          userId,
          date,
          language,
        );
      } else {
        const pending = await store.markPending({
          userId,
          localDate: date,
          reasonCode: 'manual_refresh',
          manual: true,
          triggerKey: `admin-manual-refresh:${date}:${String(current.sourceVersion + 1)}`,
        });
        if (!pending.shouldQueue) {
          result = await this.analysisService.readCurrent(
            userId,
            date,
            language,
          );
        } else if (this.analysisQueue.isConfigured) {
          const jobId = await this.analysisQueue.enqueue(
            userId,
            { date },
            language,
            pending.sourceVersion,
            'manual_refresh',
            pending.lastTriggerKey ?? undefined,
          );
          result =
            jobId != null
              ? { status: 'pending', jobId }
              : await this.analysisService.generateForVersion(
                  userId,
                  { date },
                  language,
                  pending.sourceVersion,
                );
        } else {
          const data = await this.analysisService.generateForVersion(
            userId,
            { date },
            language,
            pending.sourceVersion,
          );
          result = 'status' in data ? data : { status: 'ready', analysis: data };
        }
      }
    }

    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.analysis.refresh',
        resourceType: 'analysis',
        resourceId: userId,
        metadata: { targetUserId: userId, date, request: dto },
      }),
    );
    return result;
  }
}
