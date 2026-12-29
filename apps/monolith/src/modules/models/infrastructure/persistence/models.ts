import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService, toJsonValue } from '../../../../prisma/index.js';
import type { AssistantModel } from '../../../../common/contracts/prisma.js';
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_THINKING,
  isModelProtocol,
  parseCapabilities,
  parseThinkingConfig,
  type ModelProtocol,
} from '../../domain/shared/model-values.js';
import type {
  ModelPatch,
  ModelRecord,
  ModelWrite,
} from '../../domain/model/model.js';
import { ModelRepository } from '../../domain/model/model.js';
import type { StoredCursor } from '../../domain/provider/provider.js';

@Injectable()
export class PrismaModels extends ModelRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(
    userId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ModelRecord[]> {
    const rows = await this.prisma.orm.AssistantModel.where({ userId })
      .orderBy([(model) => model.createdAt.asc(), (model) => model.id.asc()])
      .with(
        (query) =>
          cursor != null &&
          query.cursor({
            createdAt: new Date(cursor.createdAt),
            id: cursor.id,
          }),
      )
      .limit(limit + 1)
      .all();
    return rows.map(toRecord);
  }

  async listByProvider(
    userId: string,
    providerId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ModelRecord[]> {
    const rows = await this.prisma.orm.AssistantModel.where({
      userId,
      providerId,
    })
      .orderBy([(model) => model.createdAt.asc(), (model) => model.id.asc()])
      .with(
        (query) =>
          cursor != null &&
          query.cursor({
            createdAt: new Date(cursor.createdAt),
            id: cursor.id,
          }),
      )
      .limit(limit + 1)
      .all();
    return rows.map(toRecord);
  }

  async findOwned(userId: string, id: string): Promise<ModelRecord | null> {
    const row = await this.prisma.orm.AssistantModel.where({
      id,
      userId,
    }).first();
    return row == null ? null : toRecord(row);
  }

  async create(input: ModelWrite): Promise<ModelRecord> {
    const row = await this.prisma.orm.AssistantModel.create({
      providerId: input.providerId,
      userId: input.userId,
      wireModelId: input.wireModelId,
      displayName: input.displayName,
      protocol: input.protocol,
      capabilities: toJsonValue(input.capabilities),
      thinking: toJsonValue(input.thinking),
      contextWindow: input.contextWindow,
      maxOutputTokens: input.maxOutputTokens,
      templateModelId: input.templateModelId,
      catalogVersion: input.catalogVersion,
      templateVersion: input.templateVersion,
    });
    return toRecord(row);
  }

  async update(
    userId: string,
    id: string,
    patch: ModelPatch,
  ): Promise<ModelRecord | null> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return null;
    const row = await this.prisma.orm.AssistantModel.where({ id }).updateFirst(
      (model, { fns }) => ({
        ...(patch.wireModelId !== undefined
          ? { wireModelId: patch.wireModelId }
          : {}),
        ...(patch.displayName !== undefined
          ? { displayName: patch.displayName }
          : {}),
        ...(patch.protocol !== undefined ? { protocol: patch.protocol } : {}),
        ...(patch.capabilities !== undefined
          ? { capabilities: toJsonValue(patch.capabilities) }
          : {}),
        ...(patch.thinking !== undefined
          ? { thinking: toJsonValue(patch.thinking) }
          : {}),
        ...(patch.contextWindow !== undefined
          ? { contextWindow: patch.contextWindow }
          : {}),
        ...(patch.maxOutputTokens !== undefined
          ? { maxOutputTokens: patch.maxOutputTokens }
          : {}),
        configVersion: fns.raw`${model.configVersion} + 1`.returns('pg/int4@1'),
      }),
    );
    return row == null ? null : toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const deleted = await this.prisma.orm.AssistantModel.where({
      id,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }

  async countByProvider(userId: string, providerId: string): Promise<number> {
    const counted = await this.prisma.orm.AssistantModel.where({
      userId,
      providerId,
    }).aggregate((agg) => ({ n: agg.count() }));
    return counted.n;
  }

  async deleteByProvider(userId: string, providerId: string): Promise<number> {
    return this.prisma.orm.AssistantModel.where({
      userId,
      providerId,
    }).deleteAndCount();
  }
}

function requireProtocol(value: string): ModelProtocol {
  if (isModelProtocol(value)) return value;
  throw new DomainFailureException(
    createDomainFailure({
      kind: 'internal',
      code: 'INTERNAL_ERROR',
      detail: 'Stored model protocol is not a known protocol',
    }),
  );
}

function toRecord(row: AssistantModel): ModelRecord {
  return {
    id: row.id,
    providerId: row.providerId,
    userId: row.userId,
    wireModelId: row.wireModelId,
    displayName: row.displayName,
    protocol: requireProtocol(row.protocol),
    capabilities: parseCapabilities(row.capabilities) ?? DEFAULT_CAPABILITIES,
    thinking: parseThinkingConfig(row.thinking) ?? DEFAULT_THINKING,
    contextWindow: row.contextWindow,
    maxOutputTokens: row.maxOutputTokens,
    templateModelId: row.templateModelId,
    catalogVersion: row.catalogVersion,
    configVersion: row.configVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
