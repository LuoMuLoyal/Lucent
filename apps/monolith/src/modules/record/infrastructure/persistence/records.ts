/**
 * `Records`（写侧聚合端口）的 Prisma 实现。
 *
 * ## 为什么写数据是结构化类型而不是 ORM 生成类型
 *
 * 端口在这里被**实现**，所以实现可以知道契约；但端口签名里的
 * `RecordWriteValues` 只含数据列（`RecordRow` 的列名），这里在入口处做一次
 * 收敛。好处是应用层永远不需要 import ORM 生成物，
 * `ddd-application-no-direct-prisma` 不需要豁免。
 *
 * ## ALS 事务语义
 *
 * `transaction()` 借助 `AsyncLocalStorage` 检测嵌套事务并告警：Prisma 的嵌套
 * 事务会**静默**退化成独立连接（丢掉原子性），这是最贵的静默失败之一。
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  dateOnlyFromDb,
  dateOnlyToDb,
  PrismaService,
  toJsonValueOrNull,
} from '../../../../prisma/index.js';
import type {
  MealAnalysisStatus,
  MealCalorieBucket,
  RecordKind,
} from '../../../../common/contracts/prisma.js';
import type { LucentTransaction } from '../../../../common/events/transaction-scope.js';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import type { RecordRow } from '../../domain/record/record-row.js';
import { asDailyRecordKind } from '../../domain/record/record-kind.js';
import type { RecordTrendSourceRow } from '../../domain/record/trend.js';
import {
  Records,
  type AttachmentWriteValues,
  type RecordListFilter,
  type RecordOwnershipRow,
  type RecordPage,
  type RecordPageResult,
  type RecordWriteValues,
} from '../../domain/record/records.js';
import {
  isRecordAttachmentKind,
  toDbKind,
  toRecordRow,
} from './record-mapper.js';

type RecordOrm = PrismaService['orm'];

const MEAL_ANALYSIS_STATUSES: ReadonlySet<string> = new Set([
  'analyzing',
  'analyzed',
  'analysis_failed',
]);
const MEAL_CALORIE_BUCKETS: ReadonlySet<string> = new Set([
  'low',
  'medium',
  'high',
]);

function missingRow(): never {
  throw Object.assign(new Error('missing'), {
    code: 'ORM.MUTATION_ROW_MISSING',
  });
}

function asString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return typeof value === 'string' ? value : undefined;
}

function asNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return typeof value === 'number' ? value : undefined;
}

function asDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return value instanceof Date ? value : undefined;
}

function asMealStatus(value: unknown): MealAnalysisStatus | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return typeof value === 'string' && MEAL_ANALYSIS_STATUSES.has(value)
    ? (value as MealAnalysisStatus)
    : undefined;
}

function asMealBucket(value: unknown): MealCalorieBucket | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return typeof value === 'string' && MEAL_CALORIE_BUCKETS.has(value)
    ? (value as MealCalorieBucket)
    : undefined;
}

function requireCreateFields(values: RecordWriteValues): {
  userId: string;
  kind: RecordKind;
  occurredAt: string;
} {
  const userId = values['userId'];
  const kind =
    typeof values['kind'] === 'string'
      ? asDailyRecordKind(values['kind'])
      : null;
  const occurredAt = asDate(values['occurredAt']);
  if (typeof userId !== 'string' || kind == null || occurredAt == null) {
    throw new DomainFailureException(
      createDomainFailure({
        kind: 'validation',
        code: 'VALIDATION_FAILED',
      }),
    );
  }
  return { userId, kind, occurredAt: dateOnlyToDb(occurredAt) };
}

function toRecordPatch(values: RecordWriteValues): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if (values['kind'] !== undefined) {
    patch['kind'] =
      typeof values['kind'] === 'string' ? toDbKind(values['kind']) : 'note';
  }
  if (values['occurredAt'] !== undefined) {
    const occurredAt = asDate(values['occurredAt']);
    if (occurredAt != null) patch['occurredAt'] = dateOnlyToDb(occurredAt);
  }
  const occurredTime = asString(values['occurredTime']);
  if (occurredTime !== undefined) patch['occurredTime'] = occurredTime;
  const title = asString(values['title']);
  if (title !== undefined) patch['title'] = title;
  const value = asString(values['value']);
  if (value !== undefined) patch['value'] = value;
  const unit = asString(values['unit']);
  if (unit !== undefined) patch['unit'] = unit;
  const note = asString(values['note']);
  if (note !== undefined) patch['note'] = note;
  const source = asString(values['source']);
  if (source !== undefined) patch['source'] = source;
  const eventId = asString(values['eventId']);
  if (eventId !== undefined) patch['eventId'] = eventId;
  if (values['payload'] !== undefined) {
    patch['payload'] = toJsonValueOrNull(values['payload']);
  }
  const mealAnalysisStatus = asMealStatus(values['mealAnalysisStatus']);
  if (mealAnalysisStatus !== undefined) {
    patch['mealAnalysisStatus'] = mealAnalysisStatus;
  }
  const mealAnalysisUpdatedAt = asDate(values['mealAnalysisUpdatedAt']);
  if (mealAnalysisUpdatedAt !== undefined) {
    patch['mealAnalysisUpdatedAt'] = mealAnalysisUpdatedAt;
  }
  const mealAnalysisFailureReason = asString(
    values['mealAnalysisFailureReason'],
  );
  if (mealAnalysisFailureReason !== undefined) {
    patch['mealAnalysisFailureReason'] = mealAnalysisFailureReason;
  }
  const mealHeadline = asString(values['mealHeadline']);
  if (mealHeadline !== undefined) patch['mealHeadline'] = mealHeadline;
  const mealCalorieMin = asNumber(values['mealCalorieMin']);
  if (mealCalorieMin !== undefined) patch['mealCalorieMin'] = mealCalorieMin;
  const mealCalorieMax = asNumber(values['mealCalorieMax']);
  if (mealCalorieMax !== undefined) patch['mealCalorieMax'] = mealCalorieMax;
  const mealCalorieBucket = asMealBucket(values['mealCalorieBucket']);
  if (mealCalorieBucket !== undefined) {
    patch['mealCalorieBucket'] = mealCalorieBucket;
  }
  const mealSourceRevision = asNumber(values['mealSourceRevision']);
  if (typeof mealSourceRevision === 'number') {
    patch['mealSourceRevision'] = mealSourceRevision;
  }
  const deletedAt = asDate(values['deletedAt']);
  if (deletedAt !== undefined) patch['deletedAt'] = deletedAt;
  return patch;
}

@Injectable()
export class PrismaRecords implements Records {
  private readonly logger = new Logger(PrismaRecords.name);

  /**
   * 当前 async 上下文是否已经在 `transaction()` 里。用来发现嵌套事务。
   */
  private static readonly transactionAls = new AsyncLocalStorage<boolean>();

  /** 事务内实例只带 `tx`，其余字段留空（构造器重载保证不会用它做非事务操作）。 */
  private readonly tx: LucentTransaction | null;

  constructor(
    private readonly prisma: PrismaService,
    // `LucentTransaction` is a Prisma type alias, not a class: without
    // `@Optional()` Nest tries to resolve it as a provider and fails with
    // "can't resolve dependencies of the PrismaRecords (PrismaService, ?)".
    // The DI-constructed instance always passes `undefined`; transaction-scoped
    // instances are created by `transaction()` directly.
    @Optional() tx?: LucentTransaction,
  ) {
    this.tx = tx ?? null;
  }

  private get orm(): RecordOrm {
    return this.tx?.orm.public ?? this.prisma.orm;
  }

  private async readRow(id: string): Promise<RecordRow | null> {
    const row = await this.orm.UserRecord.where({ id })
      .include('attachments', (attachments) =>
        attachments.orderBy((attachment) => attachment.createdAt.asc()),
      )
      .first();
    return row == null ? null : toRecordRow(row);
  }

  async listPage(
    filter: RecordListFilter,
    page: RecordPage,
  ): Promise<RecordPageResult> {
    const records = this.orm.UserRecord.where({
      userId: filter.userId,
      occurredAt: dateOnlyToDb(filter.occurredAt),
      deletedAt: null,
      ...(filter.kind != null ? { kind: filter.kind } : {}),
    });
    const [rows, counted] = await Promise.all([
      records
        .include('attachments', (attachments) =>
          attachments.orderBy((attachment) => attachment.createdAt.asc()),
        )
        .orderBy([
          (row) => row.occurredTime.desc({ nulls: 'last' }),
          (row) => row.createdAt.desc(),
        ])
        .offset((page.page - 1) * page.pageSize)
        .limit(page.pageSize)
        .all(),
      records.aggregate((agg) => ({ n: agg.count() })),
    ]);

    return { items: rows.map(toRecordRow), total: counted.n };
  }

  async listByDay(userId: string, occurredAt: Date): Promise<RecordRow[]> {
    const rows = await this.orm.UserRecord.where({
      userId,
      occurredAt: dateOnlyToDb(occurredAt),
      deletedAt: null,
    })
      .include('attachments', (attachments) =>
        attachments.orderBy((attachment) => attachment.createdAt.asc()),
      )
      .orderBy([
        (row) => row.occurredTime.desc({ nulls: 'last' }),
        (row) => row.createdAt.desc(),
      ])
      .all();
    return rows.map(toRecordRow);
  }

  async findById(id: string): Promise<RecordRow | null> {
    const row = await this.orm.UserRecord.where({ id, deletedAt: null })
      .include('attachments', (attachments) =>
        attachments.orderBy((attachment) => attachment.createdAt.asc()),
      )
      .first();
    return row == null ? null : toRecordRow(row);
  }

  async listTrendRows(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<RecordTrendSourceRow[]> {
    const rows = await this.orm.UserRecord.where({
      userId,
      deletedAt: null,
    })
      .where((row) => row.occurredAt.gte(dateOnlyToDb(from)))
      .where((row) => row.occurredAt.lte(dateOnlyToDb(to)))
      .select('kind', 'occurredAt', 'value', 'unit', 'payload')
      .orderBy([(row) => row.occurredAt.asc(), (row) => row.createdAt.asc()])
      .all();
    return rows.map((row) => ({
      kind: asDailyRecordKind(row.kind) ?? 'note',
      occurredAt: dateOnlyFromDb(row.occurredAt),
      value: row.value,
      unit: row.unit,
      payload: row.payload,
    }));
  }

  async findOwnership(id: string): Promise<RecordOwnershipRow | null> {
    const row = await this.orm.UserRecord.where({ id, deletedAt: null })
      .select('userId', 'kind', 'payload', 'occurredAt')
      .first();
    if (row == null) {
      return null;
    }
    return {
      userId: row.userId,
      kind: toDbKind(row.kind),
      payload: row.payload,
      occurredAt: dateOnlyFromDb(row.occurredAt),
    };
  }

  async insert(values: RecordWriteValues): Promise<RecordRow> {
    const created = await this.orm.UserRecord.create({
      ...requireCreateFields(values),
      ...toRecordPatch(values),
    });
    const row = await this.readRow(created.id);
    if (row == null) {
      missingRow();
    }
    return row;
  }

  async update(id: string, values: RecordWriteValues): Promise<RecordRow> {
    const patch = toRecordPatch(values);
    if (Object.keys(patch).length === 0) {
      const existing = await this.readRow(id);
      if (existing == null) missingRow();
      return existing;
    }
    const updated = await this.orm.UserRecord.where({ id }).updateFirst(patch);
    if (updated == null) {
      missingRow();
    }
    const row = await this.readRow(id);
    if (row == null) {
      missingRow();
    }
    return row;
  }

  async replaceAttachments(
    userId: string,
    recordId: string,
    attachments: AttachmentWriteValues[],
  ): Promise<void> {
    await this.orm.UserRecordAttachment.where({
      userId,
      recordId,
    }).deleteAndCount();
    if (attachments.length === 0) {
      return;
    }
    await this.orm.UserRecordAttachment.createAll(
      attachments.map((attachment) => {
        if (!isRecordAttachmentKind(attachment.kind)) {
          throw new DomainFailureException(
            createDomainFailure({
              kind: 'validation',
              code: 'VALIDATION_FAILED',
            }),
          );
        }
        return {
          userId: attachment.userId,
          recordId: attachment.recordId,
          kind: attachment.kind,
          objectKey: attachment.objectKey,
          bucket: attachment.bucket,
          provider: attachment.provider,
          fileName: attachment.fileName,
          contentType: attachment.contentType,
          sizeBytes: attachment.sizeBytes,
          width: attachment.width,
          height: attachment.height,
          publicUrl: attachment.publicUrl,
        };
      }),
    );
  }

  /**
   * 软删除。返回是否真的改了行：`false` 说明记录已不存在（并发删除），
   * 调用方按成功处理即可——目标状态已经成立。
   */
  async softDelete(id: string, deletedAt: Date): Promise<boolean> {
    const count = await this.orm.UserRecord.where({
      id,
      deletedAt: null,
    }).updateAndCount({ deletedAt });
    return count > 0;
  }

  async transaction<T>(fn: (tx: Records) => Promise<T>): Promise<T> {
    if (PrismaRecords.transactionAls.getStore() === true) {
      this.logger.warn(
        'Nested Prisma transaction detected — Prisma will silently degrade ' +
          'to an independent connection, losing atomicity. Move side effects ' +
          'outside the callback and ensure only DB writes that need atomicity ' +
          'are inside.',
      );
    }

    return this.prisma.db.transaction((tx) =>
      PrismaRecords.transactionAls.run(true, () =>
        fn(new PrismaRecords(this.prisma, tx)),
      ),
    );
  }
}
