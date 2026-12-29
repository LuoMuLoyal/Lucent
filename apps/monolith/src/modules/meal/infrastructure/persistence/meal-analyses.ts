/**
 * 餐食分析管线的载入与条件写。
 *
 * 读写的仍是 `userRecord` 行：记录本体归 `record`，分析状态与 payload 由本模块落库。
 */
import { Injectable } from '@nestjs/common';
import { PrismaService, toJsonValue } from '../../../../prisma/index.js';
import { RecordKind } from '../../../../common/contracts/prisma.js';
import {
  markMealAnalysisQueued,
  parseMealRecordPayload,
  toMealAnalysisColumns,
  type MealAnalysisPayload,
} from '../../domain/meal/meal-analysis.js';
import type {
  MealAnalysisCandidate,
  StaleMealAnalysisCandidate,
} from '../../domain/meal/meal-analyses.js';
import { MealAnalyses } from '../../domain/meal/meal-analyses.js';

@Injectable()
export class PrismaMealAnalyses extends MealAnalyses {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async writeAnalysis(
    recordId: string,
    sourceRevision: number,
    analysis: MealAnalysisPayload,
  ): Promise<boolean> {
    return this.conditionalAnalysisWrite(recordId, sourceRevision, analysis);
  }

  async markAnalysisFailed(
    recordId: string,
    sourceRevision: number,
    analysis: MealAnalysisPayload,
  ): Promise<boolean> {
    return this.conditionalAnalysisWrite(recordId, sourceRevision, analysis);
  }

  private async conditionalAnalysisWrite(
    recordId: string,
    sourceRevision: number,
    analysis: MealAnalysisPayload,
  ): Promise<boolean> {
    const updated = await this.prisma.orm.UserRecord.where({
      id: recordId,
      deletedAt: null,
      mealSourceRevision: sourceRevision,
    }).updateAndCount({
      payload: toJsonValue({ mealAnalysis: analysis }),
      ...toMealAnalysisColumns(analysis),
    });
    return updated > 0;
  }

  async findCandidate(recordId: string): Promise<MealAnalysisCandidate | null> {
    const row = await this.prisma.orm.UserRecord.where({
      id: recordId,
      kind: RecordKind.meal,
      deletedAt: null,
    })
      .include('attachments', (attachments) =>
        attachments
          .select('objectKey')
          .orderBy((attachment) => attachment.createdAt.asc()),
      )
      .include('user', (user) =>
        user.include('profile', (profile) => profile.select('locale')),
      )
      .first();
    if (row == null) {
      return null;
    }

    const analysis = parseMealRecordPayload(row.payload).mealAnalysis ?? null;
    return {
      id: row.id,
      userId: row.userId,
      attachmentObjectKeys: row.attachments.map(
        (attachment) => attachment.objectKey,
      ),
      sourceRevision: row.mealSourceRevision,
      locale: row.user?.profile?.locale ?? null,
      analysis,
    };
  }

  async listStaleAnalyzing(
    staleBefore: Date,
    batchSize: number,
  ): Promise<StaleMealAnalysisCandidate[]> {
    const rows = await this.prisma.orm.UserRecord.where({
      kind: RecordKind.meal,
      deletedAt: null,
      mealAnalysisStatus: 'analyzing',
    })
      .where((record) => record.updatedAt.lt(staleBefore))
      .select('id', 'userId', 'payload')
      .limit(batchSize)
      .all();

    return rows.map((row) => {
      const analysis = parseMealRecordPayload(row.payload).mealAnalysis ?? null;
      return {
        id: row.id,
        userId: row.userId,
        sourceRevision: analysis?.sourceRevision ?? 0,
        locale: analysis?.locale ?? null,
      };
    });
  }

  /**
   * 把归属当前用户的餐食重新置为 analyzing 并递增 revision。
   * 记录不存在、不是餐食或不属于该用户时返回 `null`。
   */
  async queueOwnedAnalysis(
    userId: string,
    recordId: string,
  ): Promise<MealAnalysisCandidate | null> {
    const candidate = await this.findCandidate(recordId);
    if (candidate == null || candidate.userId !== userId) {
      return null;
    }

    const queued = markMealAnalysisQueued(
      candidate.analysis == null ? null : { mealAnalysis: candidate.analysis },
    );
    const analysis = parseMealRecordPayload(queued).mealAnalysis;
    if (analysis == null) {
      return null;
    }

    await this.prisma.orm.UserRecord.where({ id: recordId }).updateFirst({
      payload: toJsonValue(queued),
      ...toMealAnalysisColumns(analysis),
    });

    return {
      ...candidate,
      sourceRevision: analysis.sourceRevision,
      analysis,
    };
  }
}
