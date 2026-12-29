/**
 * Prisma implementation of `SummaryRepositoryPort`
 * (`domain/summary/summaries.ts`, ADR-0024 §4).
 *
 * The version fence used to be inline SQL logic in
 * `repositories/summary.repository.ts`. It now lives in the aggregate
 * (`mayReplaceSummary`) and this file **applies** the decision: it reads the
 * stored `sourceVersion`, asks the aggregate, and either writes or reports
 * `{ written: false }`. The unique-key race between two concurrent writers is
 * still handled here, because it is a storage fact (`P2002` on
 * `(userId, scopeKey)`) that the domain has no way to observe.
 */

import { Injectable } from '@nestjs/common';
import {
  dateOnlyFromDbOrNull,
  dateOnlyToDbOrNull,
  PrismaService,
  toJsonValue,
} from '../../../../prisma/index.js';
import {
  DigestHistoryKind,
  type AssistantSummaryHistory,
} from '../../../../common/contracts/prisma.js';
import { formatDateOnly, parseDateOnly } from '../../../../common/index.js';
import { mayReplaceSummary, scopeKeyOf } from '../../domain/summary/summary.js';
import type { SummaryScope } from '../../domain/summary/summary.js';
import type {
  ReportRangeQuery,
  ReportSummaryRecord,
  SummaryBullet,
  SummaryRepositoryPort,
  SummaryWrite,
  TodaySummaryRecord,
} from '../../domain/summary/summaries.js';

function parseDate(value: string | null | undefined): Date | null {
  if (value == null || value.trim().length === 0) {
    return null;
  }
  return parseDateOnly(value);
}

function readBullets(raw: unknown): SummaryBullet[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.flatMap((item) => {
    if (
      item != null &&
      typeof item === 'object' &&
      'kind' in item &&
      'text' in item &&
      typeof (item as { kind?: unknown }).kind === 'string' &&
      typeof (item as { text?: unknown }).text === 'string'
    ) {
      return [
        {
          kind: (item as { kind: string }).kind,
          text: (item as { text: string }).text,
        },
      ];
    }
    return [];
  });
}

function isUniqueConflict(error: unknown): boolean {
  if (error == null || typeof error !== 'object') {
    return false;
  }
  const code = 'code' in error ? error.code : undefined;
  const sqlState = 'sqlState' in error ? error.sqlState : undefined;
  return code === '23505' || sqlState === '23505';
}

type SummaryHistoryWrite = Pick<
  AssistantSummaryHistory,
  | 'userId'
  | 'kind'
  | 'scopeKey'
  | 'date'
  | 'rangeKey'
  | 'startDate'
  | 'endDate'
  | 'generatedAt'
  | 'summary'
  | 'bullets'
  | 'actionLabel'
  | 'action'
  | 'confidenceNote'
  | 'briefingGenerated'
  | 'sourceVersion'
> & {
  payload?: AssistantSummaryHistory['payload'];
};

@Injectable()
export class PrismaSummaries implements SummaryRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async save(write: SummaryWrite): Promise<{ written: boolean }> {
    const scope = write.scope;
    const scopeKey = scopeKeyOf(scope);
    if (scopeKey == null) {
      // An unaddressable scope has no row to own; storing it would collide with
      // an addressable one. The caller built the scope, so this is a bug there.
      return { written: false };
    }

    const data = this.toUpsertData(write, scope, scopeKey);
    const existing = await this.prisma.orm.AssistantSummaryHistory.where({
      userId: write.userId,
      scopeKey,
    })
      .select('sourceVersion')
      .first();

    const allowed = mayReplaceSummary({
      storedSourceVersion: existing?.sourceVersion ?? null,
      incomingSourceVersion: write.sourceVersion ?? null,
    });
    if (!allowed) {
      return { written: false };
    }

    if (existing == null) {
      try {
        await this.prisma.orm.AssistantSummaryHistory.create(data);
        return { written: true };
      } catch (error) {
        if (!isUniqueConflict(error)) {
          throw error;
        }
        // Another writer created the row first: re-apply the fence so an older
        // version cannot replace a newer one.
        const raced = await this.prisma.orm.AssistantSummaryHistory.where({
          userId: write.userId,
          scopeKey,
        })
          .select('sourceVersion')
          .first();
        if (
          !mayReplaceSummary({
            storedSourceVersion: raced?.sourceVersion ?? null,
            incomingSourceVersion: write.sourceVersion ?? null,
          })
        ) {
          return { written: false };
        }
      }
    }

    await this.prisma.orm.AssistantSummaryHistory.where({
      userId: write.userId,
      scopeKey,
    }).updateAndCount(data);
    return { written: true };
  }

  async listRecentToday(
    userId: string,
    limit: number,
  ): Promise<TodaySummaryRecord[]> {
    const rows = await this.prisma.orm.AssistantSummaryHistory.where({
      userId,
      kind: DigestHistoryKind.today,
    })
      .orderBy((row) => row.generatedAt.desc())
      .limit(limit)
      .all();
    return rows.map((row) => this.toTodayRecord(row));
  }

  async listRecentReports(
    userId: string,
    limit: number,
  ): Promise<ReportSummaryRecord[]> {
    const rows = await this.prisma.orm.AssistantSummaryHistory.where({
      userId,
      kind: DigestHistoryKind.report,
    })
      .orderBy((row) => row.generatedAt.desc())
      .limit(limit)
      .all();
    return rows.map((row) => this.toReportRecord(row));
  }

  async findTodayByDate(
    userId: string,
    date: string,
  ): Promise<TodaySummaryRecord | null> {
    const row = await this.prisma.orm.AssistantSummaryHistory.where({
      userId,
      kind: DigestHistoryKind.today,
      date: dateOnlyToDbOrNull(parseDate(date)),
    })
      .orderBy((summary) => summary.generatedAt.desc())
      .first();
    return row == null ? null : this.toTodayRecord(row);
  }

  async findReportByRange(
    userId: string,
    query: ReportRangeQuery,
  ): Promise<ReportSummaryRecord | null> {
    const row = await this.prisma.orm.AssistantSummaryHistory.where({
      userId,
      kind: DigestHistoryKind.report,
    })
      .with(
        (summary) =>
          query.rangeKey != null && summary.where({ rangeKey: query.rangeKey }),
      )
      .with(
        (summary) =>
          query.startDate != null &&
          summary.where({
            startDate: dateOnlyToDbOrNull(parseDate(query.startDate)),
          }),
      )
      .with(
        (summary) =>
          query.endDate != null &&
          summary.where({
            endDate: dateOnlyToDbOrNull(parseDate(query.endDate)),
          }),
      )
      .orderBy((summary) => summary.generatedAt.desc())
      .first();
    return row == null ? null : this.toReportRecord(row);
  }

  private toUpsertData(
    write: SummaryWrite,
    scope: SummaryScope,
    scopeKey: string,
  ): SummaryHistoryWrite {
    const isToday = scope.kind === 'today';

    const data: SummaryHistoryWrite = {
      userId: write.userId,
      kind: isToday ? DigestHistoryKind.today : DigestHistoryKind.report,
      scopeKey,
      date: dateOnlyToDbOrNull(parseDate(scope.date)),
      rangeKey: scope.rangeKey ?? null,
      startDate: dateOnlyToDbOrNull(parseDate(scope.startDate)),
      endDate: dateOnlyToDbOrNull(parseDate(scope.endDate)),
      generatedAt: new Date(write.generatedAt),
      summary: write.summary,
      bullets: toJsonValue(isToday ? (write.bullets ?? []) : []),
      actionLabel: isToday ? (write.actionLabel ?? '') : '',
      action: isToday ? (write.action ?? '') : '',
      confidenceNote: isToday ? (write.confidenceNote ?? '') : '',
      briefingGenerated: write.briefingGenerated ?? false,
      sourceVersion: write.sourceVersion ?? null,
    };

    if (!isToday) {
      const payload: Record<string, unknown> = {};
      if (write.coverage != null) {
        payload['coverage'] = write.coverage;
      }
      if (write.observedPattern !== undefined) {
        payload['observedPattern'] = write.observedPattern;
      }
      if (write.lowRiskAction !== undefined) {
        payload['lowRiskAction'] = write.lowRiskAction;
      }
      if (write.disclaimer != null) {
        payload['disclaimer'] = write.disclaimer;
      }
      if (Object.keys(payload).length > 0) {
        data.payload = toJsonValue(payload);
      }
    }
    return data;
  }

  private toTodayRecord(row: AssistantSummaryHistory): TodaySummaryRecord {
    return {
      date: formatDateOnly(dateOnlyFromDbOrNull(row.date)),
      generatedAt: row.generatedAt.toISOString(),
      summary: row.summary,
      bullets: readBullets(row.bullets),
      actionLabel: row.actionLabel,
      action: row.action,
      confidenceNote: row.confidenceNote,
      briefingGenerated: row.briefingGenerated,
      sourceVersion: row.sourceVersion,
    };
  }

  private toReportRecord(row: AssistantSummaryHistory): ReportSummaryRecord {
    const payload = this.readReportPayload(row.payload);
    return {
      rangeKey: row.rangeKey,
      startDate: formatDateOnly(dateOnlyFromDbOrNull(row.startDate)),
      endDate: formatDateOnly(dateOnlyFromDbOrNull(row.endDate)),
      generatedAt: row.generatedAt.toISOString(),
      summary: row.summary,
      coverage: payload?.coverage ?? null,
      observedPattern: payload?.observedPattern ?? null,
      lowRiskAction: payload?.lowRiskAction ?? null,
      disclaimer: payload?.disclaimer ?? null,
      bullets: readBullets(row.bullets),
      actionLabel: row.actionLabel,
      action: row.action,
      confidenceNote: row.confidenceNote,
    };
  }

  private readReportPayload(raw: unknown): {
    coverage?: ReportSummaryRecord['coverage'];
    observedPattern?: ReportSummaryRecord['observedPattern'];
    lowRiskAction?: ReportSummaryRecord['lowRiskAction'];
    disclaimer?: string | null;
  } | null {
    if (raw == null || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    return {
      ...(obj['coverage'] != null
        ? { coverage: obj['coverage'] as ReportSummaryRecord['coverage'] }
        : {}),
      ...(obj['observedPattern'] !== undefined
        ? {
            observedPattern: obj[
              'observedPattern'
            ] as ReportSummaryRecord['observedPattern'],
          }
        : {}),
      ...(obj['lowRiskAction'] !== undefined
        ? {
            lowRiskAction: obj[
              'lowRiskAction'
            ] as ReportSummaryRecord['lowRiskAction'],
          }
        : {}),
      ...(obj['disclaimer'] != null
        ? { disclaimer: obj['disclaimer'] as string }
        : {}),
    };
  }
}
