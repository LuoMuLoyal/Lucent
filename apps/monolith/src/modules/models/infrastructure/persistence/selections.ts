import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { AssistantModelSelection } from '../../../../prisma/contract-types.js';
import {
  isThinkingEffort,
  type ThinkingEffort,
} from '../../domain/shared/model-values.js';
import {
  SelectionRepository,
  type SelectionRecord,
  type SelectionWrite,
} from '../../domain/selection/selection.js';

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
    return this.prisma.db.transaction(async (tx) => {
      const existing = await tx.orm.public.AssistantModelSelection.where({
        userId,
      }).first();
      if (existing == null) {
        const created = await tx.orm.public.AssistantModelSelection.create({
          userId,
          modelId: write.modelId,
          reasoningEffort: write.reasoningEffort,
          configVersion: 1,
        });
        return toRecord(created);
      }
      const row = await tx.orm.public.AssistantModelSelection.where({
        userId,
      }).updateFirst((selection, { fns }) => ({
        modelId: write.modelId,
        reasoningEffort: write.reasoningEffort,
        configVersion: fns.raw`${selection.configVersion} + 1`.returns(
          'pg/int4@1',
        ),
      }));
      if (row == null) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
            detail: 'Model selection disappeared during update',
          }),
        );
      }
      return toRecord(row);
    });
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
