/**
 * 读侧端口实现：跨上下文 reader port（ADR-0009）。
 *
 * 注意上限：`listFactsInRange` 最多 `MAX_READER_FACTS` 条（截断而非报错）。
 */
import { Injectable } from '@nestjs/common';
import { nonDeleted } from '../../../../common/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import { DailyRecordExportReaderPort } from '../../application/ports/records-export.js';
import {
  DailyRecordReaderPort,
  MAX_READER_FACTS,
  type DailyRecordFact,
  type DailyRecordSummaryFact,
} from '../../application/ports/records-query.js';
import { toRecordItem } from '../../application/read_models/record-item.js';
import {
  toDailyRecordFact,
  toDailyRecordFactFromColumns,
  toDailyRecordSummaryFact,
} from '../../application/read_models/record-fact.js';
import type { RecordItem } from '../../application/read_models/record-list.js';
import type { RecordKind } from '../../domain/record/record-kind.js';
import {
  recordWithAttachments,
  toDbKind,
  toRecordRow,
} from './record-mapper.js';

/**
 * 事实列的显式选择：跨模块消费者**只**拿这些列。
 *
 * 为什么要显式列而不是 `include` 整行：reader port 是公共面，多带出去的列会被
 * 下游当成契约长期依赖；显式列表让「加一列给下游」变成有意识的决定。
 */
const factSelect = {
  id: true,
  kind: true,
  occurredAt: true,
  occurredTime: true,
  title: true,
  value: true,
  unit: true,
  note: true,
  payload: true,
  mealAnalysisStatus: true,
  mealAnalysisUpdatedAt: true,
  mealAnalysisFailureReason: true,
  mealHeadline: true,
  mealCalorieMin: true,
  mealCalorieMax: true,
  mealCalorieBucket: true,
  createdAt: true,
} as const;

@Injectable()
export class PrismaRecordQueries
  extends DailyRecordReaderPort
  implements DailyRecordExportReaderPort
{
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listAllForExport(userId: string): Promise<RecordItem[]> {
    const rows = await this.prisma.userRecord.findMany({
      where: { userId, ...nonDeleted },
      include: recordWithAttachments,
      orderBy: [
        { occurredAt: 'asc' },
        { occurredTime: 'asc' },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
    });
    return rows.map((row) =>
      toRecordItem(toRecordRow(row), { includeMealPayload: true }),
    );
  }

  async listFactsInRange(
    userId: string,
    from: Date,
    to: Date,
    kinds?: RecordKind[],
  ): Promise<DailyRecordFact[]> {
    const rows = await this.prisma.userRecord.findMany({
      where: {
        userId,
        ...nonDeleted,
        occurredAt: { gte: from, lte: to },
        ...(kinds != null && kinds.length > 0
          ? { kind: { in: kinds.map(toDbKind) } }
          : {}),
      },
      select: factSelect,
      orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }],
      take: MAX_READER_FACTS,
    });

    return rows.map(toDailyRecordFactFromColumns);
  }

  async countFactsInRange(
    userId: string,
    from: Date,
    to: Date,
    kinds?: RecordKind[],
  ): Promise<number> {
    return this.prisma.userRecord.count({
      where: {
        userId,
        ...nonDeleted,
        occurredAt: { gte: from, lte: to },
        ...(kinds != null && kinds.length > 0
          ? { kind: { in: kinds.map(toDbKind) } }
          : {}),
      },
    });
  }

  async findLatestCreatedAtInRange(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<Date | null> {
    const row = await this.prisma.userRecord.findFirst({
      where: { userId, ...nonDeleted, occurredAt: { gte: from, lte: to } },
      select: { createdAt: true },
      orderBy: [{ createdAt: 'desc' }],
    });
    return row?.createdAt ?? null;
  }

  async findById(
    userId: string,
    id: string,
  ): Promise<DailyRecordSummaryFact | null> {
    const row = await this.prisma.userRecord.findFirst({
      where: { id, userId, ...nonDeleted },
      include: recordWithAttachments,
    });
    return row == null ? null : toDailyRecordSummaryFact(toRecordRow(row));
  }

  async findByIdWithAttachments(
    userId: string,
    id: string,
  ): Promise<DailyRecordFact | null> {
    const row = await this.prisma.userRecord.findFirst({
      where: { id, userId, ...nonDeleted },
      include: recordWithAttachments,
    });
    return row == null ? null : toDailyRecordFact(toRecordRow(row));
  }
}
