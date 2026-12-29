/**
 * 读侧端口实现：跨上下文 reader port（ADR-0009）。
 *
 * 注意上限：`listFactsInRange` 最多 `MAX_READER_FACTS` 条（截断而非报错）。
 */
import { Injectable } from '@nestjs/common';
import {
  dateOnlyFromDb,
  dateOnlyToDb,
  PrismaService,
} from '../../../../prisma/index.js';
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
import { toRecordRow } from './record-mapper.js';

/**
 * 事实列的显式选择：跨模块消费者**只**拿这些列。
 *
 * 为什么要显式列而不是 `include` 整行：reader port 是公共面，多带出去的列会被
 * 下游当成契约长期依赖；显式列表让「加一列给下游」变成有意识的决定。
 */
const FACT_SELECT = [
  'id',
  'kind',
  'occurredAt',
  'occurredTime',
  'title',
  'value',
  'unit',
  'note',
  'payload',
  'mealAnalysisStatus',
  'mealAnalysisUpdatedAt',
  'mealAnalysisFailureReason',
  'mealHeadline',
  'mealCalorieMin',
  'mealCalorieMax',
  'mealCalorieBucket',
  'createdAt',
] as const;

@Injectable()
export class PrismaRecordQueries
  extends DailyRecordReaderPort
  implements DailyRecordExportReaderPort
{
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listAllForExport(userId: string): Promise<RecordItem[]> {
    const rows = await this.prisma.orm.UserRecord.where({
      userId,
      deletedAt: null,
    })
      .include('attachments', (attachments) =>
        attachments.orderBy((attachment) => attachment.createdAt.asc()),
      )
      .orderBy([
        (row) => row.occurredAt.asc(),
        (row) => row.occurredTime.asc(),
        (row) => row.createdAt.asc(),
        (row) => row.id.asc(),
      ])
      .all();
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
    let records = this.prisma.orm.UserRecord.where({
      userId,
      deletedAt: null,
    })
      .where((row) => row.occurredAt.gte(dateOnlyToDb(from)))
      .where((row) => row.occurredAt.lte(dateOnlyToDb(to)));
    if (kinds != null && kinds.length > 0) {
      records = records.where((row) => row.kind.in(kinds));
    }
    const rows = await records
      .select(...FACT_SELECT)
      .orderBy([(row) => row.occurredAt.asc(), (row) => row.createdAt.asc()])
      .limit(MAX_READER_FACTS)
      .all();

    return rows.map((row) =>
      toDailyRecordFactFromColumns({
        ...row,
        occurredAt: dateOnlyFromDb(row.occurredAt),
      }),
    );
  }

  async countFactsInRange(
    userId: string,
    from: Date,
    to: Date,
    kinds?: RecordKind[],
  ): Promise<number> {
    let records = this.prisma.orm.UserRecord.where({
      userId,
      deletedAt: null,
    })
      .where((row) => row.occurredAt.gte(dateOnlyToDb(from)))
      .where((row) => row.occurredAt.lte(dateOnlyToDb(to)));
    if (kinds != null && kinds.length > 0) {
      records = records.where((row) => row.kind.in(kinds));
    }
    const counted = await records.aggregate((agg) => ({ n: agg.count() }));
    return counted.n;
  }

  async findLatestCreatedAtInRange(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<Date | null> {
    const row = await this.prisma.orm.UserRecord.where({
      userId,
      deletedAt: null,
    })
      .where((row) => row.occurredAt.gte(dateOnlyToDb(from)))
      .where((row) => row.occurredAt.lte(dateOnlyToDb(to)))
      .select('createdAt')
      .orderBy((row) => row.createdAt.desc())
      .first();
    return row?.createdAt ?? null;
  }

  async findById(
    userId: string,
    id: string,
  ): Promise<DailyRecordSummaryFact | null> {
    const row = await this.prisma.orm.UserRecord.where({
      id,
      userId,
      deletedAt: null,
    })
      .include('attachments', (attachments) =>
        attachments.orderBy((attachment) => attachment.createdAt.asc()),
      )
      .first();
    return row == null ? null : toDailyRecordSummaryFact(toRecordRow(row));
  }

  async findByIdWithAttachments(
    userId: string,
    id: string,
  ): Promise<DailyRecordFact | null> {
    const row = await this.prisma.orm.UserRecord.where({
      id,
      userId,
      deletedAt: null,
    })
      .include('attachments', (attachments) =>
        attachments.orderBy((attachment) => attachment.createdAt.asc()),
      )
      .first();
    return row == null ? null : toDailyRecordFact(toRecordRow(row));
  }
}
