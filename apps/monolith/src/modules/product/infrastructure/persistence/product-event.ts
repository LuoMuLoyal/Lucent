import { Injectable } from '@nestjs/common';

import { isDomainFailure } from '../../../../common/result/index.js';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
  EventStatus,
  ProductEventLogName,
  ProductEventLogResult,
  ProductEventLogSurface,
  UserDevicePlatform,
} from '../../../../common/contracts/prisma.js';
import {
  ProductEventLog,
  type FunnelAggregateRow,
  type FunnelWindow,
  type ProductEventRow,
} from '../../application/ports/product-event.js';

const PRODUCT_EVENT_NAMES = new Set<string>(Object.values(ProductEventLogName));
const PRODUCT_EVENT_SURFACES = new Set<string>(
  Object.values(ProductEventLogSurface),
);
const PRODUCT_EVENT_RESULTS = new Set<string>(
  Object.values(ProductEventLogResult),
);
const EVENT_STATUSES = new Set<string>(Object.values(EventStatus));
const DEVICE_PLATFORMS = new Set<string>(Object.values(UserDevicePlatform));

function isProductEventLogName(value: string): value is ProductEventLogName {
  return PRODUCT_EVENT_NAMES.has(value);
}

function isProductEventLogSurface(
  value: string,
): value is ProductEventLogSurface {
  return PRODUCT_EVENT_SURFACES.has(value);
}

function isProductEventLogResult(
  value: string,
): value is ProductEventLogResult {
  return PRODUCT_EVENT_RESULTS.has(value);
}

function isEventStatus(value: string): value is EventStatus {
  return EVENT_STATUSES.has(value);
}

function isUserDevicePlatform(value: string): value is UserDevicePlatform {
  return DEVICE_PLATFORMS.has(value);
}

function invalidEnum(): never {
  throw new DomainFailureException(
    createDomainFailure({
      kind: 'validation',
      code: 'VALIDATION_FAILED',
    }),
  );
}

function readErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  return typeof error.code === 'string' ? error.code : undefined;
}

function readSqlState(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('sqlState' in error)) {
    return undefined;
  }
  return typeof error.sqlState === 'string' ? error.sqlState : undefined;
}

/**
 * `ProductEventLog` 端口的 Prisma 实现。
 *
 * ## `describeFailure` 为什么在这里
 *
 * 「什么算稳定可记录的错误标识」是 **Prisma 的知识**：只有已知请求错误才有
 * `P10xx/P20xx`、`ORM.*` 或 SQLSTATE 这类稳定码，其它错误的原文可能带连接串、
 * 主机名、表名。把它放进应用层就等于让应用层 import ORM 生成物——
 * `arch:check` 会拦，且那也确实不是应用层该知道的。
 */
@Injectable()
export class PrismaProductEventLog extends ProductEventLog {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async insertBatch(rows: ProductEventRow[]): Promise<number> {
    if (rows.length === 0) {
      return 0;
    }

    return this.prisma.orm.UserProductEventLog.createAndCount(
      rows.map((row) => {
        const eventStatus = row.eventStatus;
        if (
          !isProductEventLogName(row.name) ||
          !isProductEventLogSurface(row.surface) ||
          !isProductEventLogResult(row.result) ||
          !isUserDevicePlatform(row.platform) ||
          (eventStatus != null && !isEventStatus(eventStatus))
        ) {
          invalidEnum();
        }
        return {
          userId: row.userId,
          clientEventId: row.clientEventId,
          name: row.name,
          surface: row.surface,
          result: row.result,
          eventStatus,
          suggestionRuleCode: row.suggestionRuleCode,
          appVersion: row.appVersion,
          platform: row.platform,
          occurredAt: row.occurredAt,
        };
      }),
      {
        // 唯一约束 (userId, clientEventId) + 跳过重复 = 幂等批写。
        onConflict: 'skip',
        conflictOn: ['userId', 'clientEventId'],
      },
    );
  }

  async aggregateByDay(window: FunnelWindow): Promise<FunnelAggregateRow[]> {
    const start = window.start.toISOString();
    const end = window.end.toISOString();
    const plan = this.prisma.db.raw.sql`
      SELECT to_char(date_trunc('day', occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
             name::text AS name,
             COUNT(*)::int AS count
      FROM product_events
      WHERE occurred_at >= ${start}::timestamptz AND occurred_at < ${end}::timestamptz
      GROUP BY 1, 2
    `
      .returnsRow({
        day: 'pg/text@1',
        name: 'pg/text@1',
        count: 'pg/int4@1',
      })
      .build();
    return await this.prisma.db.query(plan);
  }

  describeFailure(failure: unknown): string {
    if (isDomainFailure(failure)) {
      const causeCode = readErrorCode(failure.cause);
      if (causeCode != null) {
        return `prisma ${causeCode}`;
      }
      const causeSqlState = readSqlState(failure.cause);
      if (causeSqlState != null) {
        return `prisma ${causeSqlState}`;
      }
      return `domain ${failure.code}`;
    }
    const code = readErrorCode(failure);
    if (code != null) {
      return `prisma ${code}`;
    }
    const sqlState = readSqlState(failure);
    if (sqlState != null) {
      return `prisma ${sqlState}`;
    }
    if (failure instanceof Error) {
      return failure.constructor.name;
    }
    return 'unknown error';
  }
}
