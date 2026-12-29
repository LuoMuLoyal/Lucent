import { Injectable, Logger } from '@nestjs/common';
import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { PrismaService, toJsonValueOrNull } from '../../../prisma/index.js';
import { fromPrismaResult } from '../../../common/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../common/result/index.js';
import { MetricsService } from '../../../common/metrics/metrics.service.js';

/** Input for a single audit log entry. */
export interface AuditLogEntry {
  userId: string;
  action: string;
  resourceType?: string;
  resourceId?: string;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string;
  userAgent?: string;
}

export interface AuditLogListQuery {
  page: number;
  limit: number;
  userId?: string;
  action?: string;
  resourceType?: string;
  createdFrom?: Date;
  createdTo?: Date;
}

export interface AuditLogListItem {
  id: string;
  userId: string;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  createdAt: string;
}

export interface AuditLogListResult {
  items: AuditLogListItem[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Writes security-sensitive operation records to the `audit_logs` table.
 *
 * `log()` returns a `ResultAsync<void, DomainFailure>` (known Prisma request
 * errors map via `fromPrismaResult`; unknown DB/connection errors rethrow).
 * Callers that may await the outcome can handle the Err explicitly.
 *
 * `logFireAndForget` is the fire-and-forget contract: callers invoke it
 * without awaiting so the request path is never blocked by audit persistence.
 * Failures are never propagated — each one records a structured warn log and
 * increments the audit-write failure metric, so a silent audit gap stays
 * observable (Task 9 constraint: fire-and-forget requires failure metric +
 * structured log + main flow not blocked).
 */
@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: MetricsService,
  ) {}

  /**
   * Persists an audit log entry. Known Prisma request errors are mapped to
   * DomainFailure; unknown errors rethrow (the fire-and-forget wrapper folds
   * both outcomes).
   */
  log(entry: AuditLogEntry): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(
      Promise.resolve(
        this.prisma.orm.AuditLog.create({
          userId: entry.userId,
          action: entry.action,
          resourceType: entry.resourceType ?? null,
          resourceId: entry.resourceId ?? null,
          metadata: toJsonValueOrNull(entry.metadata ?? null),
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
        }),
      ).then(() => undefined),
    );
  }

  async listEntries(query: AuditLogListQuery): Promise<AuditLogListResult> {
    const { userId, action, resourceType, createdFrom, createdTo } = query;
    const filtered = this.prisma.orm.AuditLog.with(
      optionalFilters({ userId, action, resourceType }),
    )
      .with(
        (logs) =>
          createdFrom !== undefined &&
          logs.where((log) => log.createdAt.gte(createdFrom)),
      )
      .with(
        (logs) =>
          createdTo !== undefined &&
          logs.where((log) => log.createdAt.lte(createdTo)),
      );
    const [entries, counted] = await Promise.all([
      filtered
        .select(
          'id',
          'userId',
          'action',
          'resourceType',
          'resourceId',
          'createdAt',
        )
        .orderBy([(log) => log.createdAt.desc(), (log) => log.id.desc()])
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      filtered.aggregate((agg) => ({ n: agg.count() })),
    ]);

    return {
      items: entries.map((entry) => ({
        id: entry.id,
        userId: entry.userId,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId,
        createdAt: entry.createdAt.toISOString(),
      })),
      total: counted.n,
      page: query.page,
      limit: query.limit,
    };
  }

  /**
   * Convenience wrapper that logs and does not await — use this from
   * controller methods where the audit write should not block the
   * response. Both Err and rejected outcomes are folded into a structured
   * warn log + failure metric; the caller flow is never affected.
   */
  logFireAndForget(entry: AuditLogEntry): void {
    this.log(entry)
      .match(
        () => undefined,
        (failure) => {
          this.logWriteFailure(entry, failure.code);
          this.metrics.recordAuditLogWriteFailure(entry.action);
        },
      )
      .catch((error: unknown) => {
        this.logWriteFailure(
          entry,
          error instanceof Error ? error.message : String(error),
        );
        this.metrics.recordAuditLogWriteFailure(entry.action);
      });
  }

  private logWriteFailure(entry: AuditLogEntry, reason: string): void {
    this.logger.warn(
      `Failed to write audit log (action=${entry.action}, userId=${entry.userId}): ${reason}`,
    );
  }
}
