import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
  DEFAULT_CAPABILITIES,
  DEFAULT_THINKING,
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

function cursorWhere(
  cursor: StoredCursor | null,
): Prisma.AssistantModelWhereInput {
  if (cursor == null) return {};
  const createdAt = new Date(cursor.createdAt);
  return {
    OR: [
      { createdAt: { gt: createdAt } },
      { createdAt, id: { gt: cursor.id } },
    ],
  };
}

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
    const rows = await this.prisma.assistantModel.findMany({
      where: { userId, ...cursorWhere(cursor) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toRecord);
  }

  async listByProvider(
    userId: string,
    providerId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ModelRecord[]> {
    const rows = await this.prisma.assistantModel.findMany({
      where: { userId, providerId, ...cursorWhere(cursor) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toRecord);
  }

  async findOwned(userId: string, id: string): Promise<ModelRecord | null> {
    const row = await this.prisma.assistantModel.findFirst({
      where: { id, userId },
    });
    return row == null ? null : toRecord(row);
  }

  async create(input: ModelWrite): Promise<ModelRecord> {
    const row = await this.prisma.assistantModel.create({
      data: {
        providerId: input.providerId,
        userId: input.userId,
        wireModelId: input.wireModelId,
        displayName: input.displayName,
        protocol: input.protocol,
        capabilities: input.capabilities as unknown as Prisma.InputJsonValue,
        thinking: input.thinking as unknown as Prisma.InputJsonValue,
        contextWindow: input.contextWindow,
        maxOutputTokens: input.maxOutputTokens,
        templateModelId: input.templateModelId,
        catalogVersion: input.catalogVersion,
        templateVersion: input.templateVersion,
      },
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
    const row = await this.prisma.assistantModel.update({
      where: { id },
      data: {
        ...(patch.wireModelId !== undefined
          ? { wireModelId: patch.wireModelId }
          : {}),
        ...(patch.displayName !== undefined
          ? { displayName: patch.displayName }
          : {}),
        ...(patch.protocol !== undefined ? { protocol: patch.protocol } : {}),
        ...(patch.capabilities !== undefined
          ? {
              capabilities:
                patch.capabilities as unknown as Prisma.InputJsonValue,
            }
          : {}),
        ...(patch.thinking !== undefined
          ? { thinking: patch.thinking as unknown as Prisma.InputJsonValue }
          : {}),
        ...(patch.contextWindow !== undefined
          ? { contextWindow: patch.contextWindow }
          : {}),
        ...(patch.maxOutputTokens !== undefined
          ? { maxOutputTokens: patch.maxOutputTokens }
          : {}),
        configVersion: { increment: 1 },
      },
    });
    return toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.assistantModel.deleteMany({
      where: { id, userId },
    });
    return result.count > 0;
  }

  async countByProvider(userId: string, providerId: string): Promise<number> {
    return this.prisma.assistantModel.count({
      where: { userId, providerId },
    });
  }

  async deleteByProvider(userId: string, providerId: string): Promise<number> {
    const result = await this.prisma.assistantModel.deleteMany({
      where: { userId, providerId },
    });
    return result.count;
  }
}

function toRecord(row: {
  id: string;
  providerId: string;
  userId: string;
  wireModelId: string;
  displayName: string;
  protocol: string;
  capabilities: Prisma.JsonValue;
  thinking: Prisma.JsonValue;
  contextWindow: number | null;
  maxOutputTokens: number | null;
  templateModelId: string | null;
  catalogVersion: string | null;
  configVersion: number;
  createdAt: Date;
  updatedAt: Date;
}): ModelRecord {
  return {
    id: row.id,
    providerId: row.providerId,
    userId: row.userId,
    wireModelId: row.wireModelId,
    displayName: row.displayName,
    protocol: row.protocol as ModelProtocol,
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
