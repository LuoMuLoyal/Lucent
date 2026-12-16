import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { ModelProtocol } from '../../domain/shared/model-values.js';
import {
  parseProviderConfig,
  type ProviderPatch,
  type ProviderRecord,
  type ProviderWrite,
  type StoredCursor,
} from '../../domain/provider/provider.js';
import { ProviderRepository } from '../../domain/provider/providers.js';

function cursorWhere(
  cursor: StoredCursor | null,
): Prisma.AssistantModelProviderWhereInput {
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
export class PrismaModelProviders extends ProviderRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(
    userId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ProviderRecord[]> {
    const rows = await this.prisma.assistantModelProvider.findMany({
      where: { userId, ...cursorWhere(cursor) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toRecord);
  }

  async findOwned(userId: string, id: string): Promise<ProviderRecord | null> {
    const row = await this.prisma.assistantModelProvider.findFirst({
      where: { id, userId },
    });
    return row == null ? null : toRecord(row);
  }

  async create(input: ProviderWrite): Promise<ProviderRecord> {
    const row = await this.prisma.assistantModelProvider.create({
      data: {
        userId: input.userId,
        templateKey: input.templateKey,
        templateVersion: input.templateVersion,
        displayName: input.displayName,
        protocol: input.protocol,
        baseUrl: input.baseUrl,
        config: input.config as Prisma.InputJsonValue,
        credentialHeaderNames: [...input.credentialHeaderNames],
      },
    });
    return toRecord(row);
  }

  async update(
    userId: string,
    id: string,
    patch: ProviderPatch,
  ): Promise<ProviderRecord | null> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return null;
    const row = await this.prisma.assistantModelProvider.update({
      where: { id },
      data: {
        ...(patch.displayName !== undefined
          ? { displayName: patch.displayName }
          : {}),
        ...(patch.protocol !== undefined ? { protocol: patch.protocol } : {}),
        ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
        ...(patch.config !== undefined
          ? { config: patch.config as Prisma.InputJsonValue }
          : {}),
        ...(patch.credentialHeaderNames !== undefined
          ? { credentialHeaderNames: [...patch.credentialHeaderNames] }
          : {}),
        configVersion: { increment: 1 },
      },
    });
    return toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.assistantModelProvider.deleteMany({
      where: { id, userId },
    });
    return result.count > 0;
  }
}

function toRecord(row: {
  id: string;
  userId: string;
  templateKey: string | null;
  templateVersion: string | null;
  displayName: string;
  protocol: string | null;
  baseUrl: string | null;
  config: Prisma.JsonValue | null;
  credentialHeaderNames: string[];
  configVersion: number;
  createdAt: Date;
  updatedAt: Date;
}): ProviderRecord {
  return {
    id: row.id,
    userId: row.userId,
    templateKey: row.templateKey,
    templateVersion: row.templateVersion,
    displayName: row.displayName,
    protocol: row.protocol as ModelProtocol | null,
    baseUrl: row.baseUrl,
    config: parseProviderConfig(row.config) ?? {},
    credentialHeaderNames: row.credentialHeaderNames,
    configVersion: row.configVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
