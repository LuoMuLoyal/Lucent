import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { IsolationLevel } from '@prisma/orm-postgres/runtime';
import { parseDateOnly } from '../../../../common/index.js';
import {
  dateOnlyFromDb,
  dateOnlyToDb,
  PrismaService,
} from '../../../../prisma/index.js';
import type { UserAnalysisMaterialization } from '../../../../common/contracts/prisma.js';
import type { LucentTransaction } from '../../../../common/events/transaction-scope.js';
import type { AnalysisMaterialization } from '../../application/ports/materialization.js';
import type { AnalysisGenerationClaim } from '../../application/ports/materialization.js';
export type { AnalysisGenerationClaim };
import {
  TODAY_ANALYSIS_MAX_GENERATIONS_PER_DATE,
  TODAY_ANALYSIS_CLAIM_TIMEOUT_MS,
  TODAY_ANALYSIS_REFRESH_COOLDOWN_MS,
  type MarkTodayAnalysisPendingInput,
  type MarkTodayAnalysisFailedInput,
  type MarkTodayAnalysisReadyInput,
  type AnalysisMaterializationRow,
  type AnalysisMaterializationView,
} from './materialization.types.js';

export interface AnalysisPendingResult extends AnalysisMaterializationView {
  shouldQueue: boolean;
}

type AnalysisOrm = PrismaService['orm'];

function reasonCodesFromDb(
  codes: UserAnalysisMaterialization['reasonCodes'],
): string[] {
  return [...codes];
}

function toMaterializationRow(
  row: UserAnalysisMaterialization,
): AnalysisMaterializationRow {
  return {
    id: row.id,
    userId: row.userId,
    localDate: dateOnlyFromDb(row.localDate),
    sourceVersion: row.sourceVersion,
    computedVersion: row.computedVersion,
    status: row.status,
    reasonCodes: reasonCodesFromDb(row.reasonCodes),
    generationCount: row.generationCount,
    activeVersion: row.activeVersion,
    activeAt: row.activeAt,
    lastManualAt: row.lastManualAt,
    lastTriggerKey: row.lastTriggerKey,
    lastErrorCode: row.lastErrorCode,
    queuedAt: row.queuedAt,
    computedAt: row.computedAt,
    updatedAt: row.updatedAt,
  };
}

function isRetryableConflict(error: unknown): boolean {
  if (error == null || typeof error !== 'object') {
    return false;
  }
  const code = 'code' in error ? error.code : undefined;
  const sqlState = 'sqlState' in error ? error.sqlState : undefined;
  return (
    code === 'P2002' ||
    code === 'P2034' ||
    code === '23505' ||
    code === '40001' ||
    code === '40P01' ||
    sqlState === '23505' ||
    sqlState === '40001' ||
    sqlState === '40P01'
  );
}

@Injectable()
export class AnalysisMaterializationStore implements AnalysisMaterialization {
  constructor(private readonly prisma: PrismaService) {}

  private rows(orm: AnalysisOrm = this.prisma.orm) {
    return orm.UserAnalysisMaterialization;
  }

  async readStatus(
    userId: string,
    localDate: string,
  ): Promise<AnalysisMaterializationView> {
    const date = parseDateOnly(localDate);
    const found = await this.rows()
      .where({ userId, localDate: dateOnlyToDb(date) })
      .first();

    if (found == null) {
      return {
        id: '',
        userId,
        localDate: date,
        sourceVersion: 0,
        computedVersion: 0,
        status: 'empty',
        reasonCodes: [],
        generationCount: 0,
        activeVersion: null,
        activeAt: null,
        lastManualAt: null,
        lastTriggerKey: null,
        lastErrorCode: null,
        queuedAt: null,
        computedAt: null,
        updatedAt: date,
      };
    }

    const row = toMaterializationRow(found);
    return { ...row, status: this.toPublicStatus(row) };
  }

  async markPending(
    input: MarkTodayAnalysisPendingInput,
  ): Promise<AnalysisPendingResult> {
    const localDate = parseDateOnly(input.localDate);
    const localDateDb = dateOnlyToDb(localDate);
    const result = await this.runSerializableTransaction(async (tx) => {
      const currentRow = await tx.orm.public.UserAnalysisMaterialization.where({
        userId: input.userId,
        localDate: localDateDb,
      }).first();
      const current =
        currentRow == null ? null : toMaterializationRow(currentRow);
      const queuedAt = new Date();

      if (
        current?.lastTriggerKey != null &&
        current.lastTriggerKey === input.triggerKey
      ) {
        return { row: current, shouldQueue: false };
      }

      const hasActiveClaim = current?.activeVersion != null;
      const nextVersion = Math.max(
        current == null
          ? 0
          : hasActiveClaim || current.status !== 'pending'
            ? current.sourceVersion + 1
            : current.sourceVersion,
        input.requestedSourceVersion ?? 0,
      );
      const generationCount = current?.generationCount ?? 0;
      const capped = generationCount >= TODAY_ANALYSIS_MAX_GENERATIONS_PER_DATE;
      const nextStatus = capped ? ('capped' as const) : ('pending' as const);
      const reasonCodes = [
        ...new Set([...(current?.reasonCodes ?? []), input.reasonCode]),
      ];
      const data = {
        sourceVersion: nextVersion,
        status: nextStatus,
        reasonCodes,
        activeVersion: null,
        activeAt: null,
        lastTriggerKey: input.triggerKey ?? null,
        lastErrorCode: null,
        queuedAt,
        ...(input.manual ? { lastManualAt: queuedAt } : {}),
      };

      const written =
        current == null
          ? await tx.orm.public.UserAnalysisMaterialization.create({
              userId: input.userId,
              localDate: localDateDb,
              sourceVersion: nextVersion,
              computedVersion: 0,
              status: nextStatus,
              reasonCodes,
              generationCount: 0,
              activeVersion: null,
              activeAt: null,
              lastManualAt: input.manual ? queuedAt : null,
              lastTriggerKey: input.triggerKey ?? null,
              lastErrorCode: null,
              queuedAt,
            })
          : await tx.orm.public.UserAnalysisMaterialization.where({
              id: current.id,
            }).updateFirst(data);

      if (written == null) {
        throw Object.assign(new Error('missing'), {
          code: 'ORM.MUTATION_ROW_MISSING',
        });
      }

      const row = toMaterializationRow(written);
      return {
        row,
        shouldQueue:
          !capped &&
          (current == null ||
            hasActiveClaim ||
            current.status !== 'pending' ||
            nextVersion > current.sourceVersion),
      };
    });

    const view = {
      ...result.row,
      status: this.toPublicStatus(result.row),
    };
    return {
      ...view,
      shouldQueue: result.shouldQueue,
    };
  }

  async claimGeneration(
    userId: string,
    localDate: string,
    sourceVersion: number,
  ): Promise<AnalysisGenerationClaim> {
    const current = await this.readStatus(userId, localDate);
    if (current.sourceVersion !== sourceVersion) {
      return { claimed: false, status: 'stale' };
    }
    const localDateDb = dateOnlyToDb(parseDateOnly(localDate));
    if (current.generationCount >= TODAY_ANALYSIS_MAX_GENERATIONS_PER_DATE) {
      await this.rows()
        .where({
          userId,
          localDate: localDateDb,
          sourceVersion,
        })
        .updateAndCount({ status: 'capped' });
      return { claimed: false, status: 'capped' };
    }
    const nextActiveVersion = sourceVersion + current.generationCount;
    if (current.activeVersion != null) {
      const expiredAt = new Date(Date.now() - TODAY_ANALYSIS_CLAIM_TIMEOUT_MS);
      const reclaimed = await this.rows()
        .where({
          userId,
          localDate: localDateDb,
          sourceVersion,
          status: 'pending',
          activeVersion: current.activeVersion,
        })
        .with((query) =>
          current.activeAt == null
            ? query.where({ activeAt: null })
            : query.where((row) => row.activeAt.lte(expiredAt)),
        )
        .updateAndCount({ activeVersion: null, activeAt: null });
      if (reclaimed === 0) {
        return { claimed: false, status: 'busy' };
      }
    }

    const count = await this.rows()
      .where({
        userId,
        localDate: localDateDb,
        sourceVersion,
        status: 'pending',
        activeVersion: null,
      })
      .where((row) =>
        row.generationCount.lt(TODAY_ANALYSIS_MAX_GENERATIONS_PER_DATE),
      )
      .updateAndCount((row, { fns }) => ({
        activeVersion: nextActiveVersion,
        activeAt: new Date(),
        generationCount: fns.raw`${row.generationCount} + 1`.returns(
          'pg/int4@1',
        ),
        status: 'pending',
      }));
    return count === 1
      ? {
          claimed: true,
          status: 'claimed',
          activeVersion: nextActiveVersion,
        }
      : { claimed: false, status: 'busy' };
  }

  private async runSerializableTransaction<T>(
    callback: (tx: LucentTransaction) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await this.prisma.db.transaction(callback, {
          isolationLevel: IsolationLevel.Serializable,
        });
      } catch (error) {
        if (attempt === 0 && isRetryableConflict(error)) {
          continue;
        }
        throw error;
      }
    }
    throw new InternalServerErrorException(
      'TODAY_ANALYSIS_TRANSACTION_RETRY_EXHAUSTED',
    );
  }

  async markReady(input: MarkTodayAnalysisReadyInput): Promise<boolean> {
    const count = await this.rows()
      .where({
        userId: input.userId,
        localDate: dateOnlyToDb(parseDateOnly(input.localDate)),
        sourceVersion: input.sourceVersion,
        activeVersion: input.activeVersion,
        status: 'pending',
      })
      .updateAndCount({
        computedVersion: input.sourceVersion,
        status: 'ready',
        computedAt: new Date(),
        activeVersion: null,
        activeAt: null,
        lastErrorCode: null,
      });
    return count === 1;
  }

  async markFailed(input: MarkTodayAnalysisFailedInput): Promise<boolean> {
    const count = await this.rows()
      .where({
        userId: input.userId,
        localDate: dateOnlyToDb(parseDateOnly(input.localDate)),
        sourceVersion: input.sourceVersion,
        activeVersion: input.activeVersion,
        status: 'pending',
      })
      .updateAndCount({
        status: 'failed',
        lastErrorCode: input.errorCode,
        activeVersion: null,
        activeAt: null,
      });
    return count === 1;
  }

  async releaseClaim(
    userId: string,
    localDate: string,
    sourceVersion: number,
    activeVersion: number,
  ): Promise<void> {
    await this.rows()
      .where({
        userId,
        localDate: dateOnlyToDb(parseDateOnly(localDate)),
        sourceVersion,
        activeVersion,
        status: 'pending',
      })
      .updateAndCount({ activeVersion: null, activeAt: null });
  }

  isRefreshCoolingDown(status: AnalysisMaterializationView): boolean {
    return (
      status.lastManualAt != null &&
      Date.now() - status.lastManualAt.getTime() <
        TODAY_ANALYSIS_REFRESH_COOLDOWN_MS
    );
  }

  private toPublicStatus(
    row: AnalysisMaterializationRow,
  ): AnalysisMaterializationView['status'] {
    if (row.status === 'capped') return 'stale';
    if (row.sourceVersion > row.computedVersion && row.computedVersion > 0) {
      return 'stale';
    }
    return row.status;
  }
}
