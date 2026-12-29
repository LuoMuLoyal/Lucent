import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { AssistantModelSelection } from '../../../../common/contracts/prisma.js';
import {
  isThinkingEffort,
  type ThinkingEffort,
} from '../../domain/shared/model-values.js';
import {
  SelectionRepository,
  type SelectionRecord,
  type SelectionWrite,
} from '../../domain/selection/selection.js';

const UPSERT_ATTEMPTS = 3;

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? error.code : undefined;
  const sqlState = 'sqlState' in error ? error.sqlState : undefined;
  return code === '23505' || sqlState === '23505';
}

@Injectable()
export class PrismaModelSelections extends SelectionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByUser(userId: string): Promise<SelectionRecord | null> {
    const row = await this.prisma.orm.AssistantModelSelection.where({
      userId,
    }).first();
    return row == null ? null : toRecord(row);
  }

  async upsert(
    userId: string,
    write: SelectionWrite,
  ): Promise<SelectionRecord> {
    let lastConflict: unknown;
    for (let attempt = 0; attempt < UPSERT_ATTEMPTS; attempt += 1) {
      const existing = await this.prisma.orm.AssistantModelSelection.where({
        userId,
      }).first();
      if (existing == null) {
        try {
          const created = await this.prisma.orm.AssistantModelSelection.create({
            userId,
            modelId: write.modelId,
            reasoningEffort: write.reasoningEffort,
            configVersion: 1,
          });
          return toRecord(created);
        } catch (error) {
          if (isUniqueViolation(error)) {
            lastConflict = error;
            continue;
          }
          throw error;
        }
      }
      const row = await this.prisma.orm.AssistantModelSelection.where({
        userId,
      }).updateFirst((selection, { fns }) => ({
        modelId: write.modelId,
        reasoningEffort: write.reasoningEffort,
        configVersion: fns.raw`${selection.configVersion} + 1`.returns(
          'pg/int4@1',
        ),
      }));
      if (row != null) {
        return toRecord(row);
      }
    }
    throw new DomainFailureException(
      createDomainFailure({
        kind: 'conflict',
        code: 'RESOURCE_CONFLICT',
        detail: 'Model selection upsert lost repeated concurrent creates.',
        cause: lastConflict,
      }),
    );
  }

  async clear(userId: string): Promise<void> {
    await this.prisma.orm.AssistantModelSelection.where({
      userId,
    }).deleteAndCount();
  }

  async countByModel(modelId: string): Promise<number> {
    const counted = await this.prisma.orm.AssistantModelSelection.where({
      modelId,
    }).aggregate((agg) => ({ n: agg.count() }));
    return counted.n;
  }
}

function toRecord(row: AssistantModelSelection): SelectionRecord {
  return {
    userId: row.userId,
    modelId: row.modelId,
    reasoningEffort: toEffort(row.reasoningEffort),
    configVersion: row.configVersion,
    updatedAt: row.updatedAt,
  };
}

function toEffort(value: string | null): ThinkingEffort | null {
  if (value == null || !isThinkingEffort(value)) return null;
  return value;
}
