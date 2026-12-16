import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import type {
  ModelAuthMethod,
  ModelConnectionStatus,
} from '../../domain/shared/model-values.js';
import {
  parseCloudConfig,
  type ConnectionPatch,
  type ConnectionRecord,
  type ConnectionWrite,
} from '../../domain/connection/connection.js';
import { ConnectionRepository } from '../../domain/connection/connection.js';
import type { StoredCursor } from '../../domain/provider/provider.js';

function cursorWhere(
  cursor: StoredCursor | null,
): Prisma.AssistantModelConnectionWhereInput {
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
export class PrismaModelConnections extends ConnectionRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(
    userId: string,
    providerId: string | null,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<ConnectionRecord[]> {
    const rows = await this.prisma.assistantModelConnection.findMany({
      where: {
        userId,
        ...(providerId == null ? {} : { providerId }),
        ...cursorWhere(cursor),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toRecord);
  }

  async findOwned(
    userId: string,
    id: string,
  ): Promise<ConnectionRecord | null> {
    const row = await this.prisma.assistantModelConnection.findFirst({
      where: { id, userId },
    });
    return row == null ? null : toRecord(row);
  }

  async create(input: ConnectionWrite): Promise<ConnectionRecord> {
    const row = await this.prisma.assistantModelConnection.create({
      data: {
        providerId: input.providerId,
        userId: input.userId,
        displayName: input.displayName,
        authMethod: input.authMethod,
        status: input.status,
        modelAllowList:
          input.modelAllowList == null
            ? Prisma.DbNull
            : (input.modelAllowList as Prisma.InputJsonValue),
        cloudConfig: input.cloudConfig as Prisma.InputJsonValue,
        identitySummary: input.identitySummary,
        expiresAt: input.expiresAt,
        disconnectedAt: input.disconnectedAt,
      },
    });
    return toRecord(row);
  }

  async update(
    userId: string,
    id: string,
    patch: ConnectionPatch,
  ): Promise<ConnectionRecord | null> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return null;
    const row = await this.prisma.assistantModelConnection.update({
      where: { id },
      data: {
        ...(patch.displayName !== undefined
          ? { displayName: patch.displayName }
          : {}),
        ...(patch.authMethod !== undefined
          ? { authMethod: patch.authMethod }
          : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.modelAllowList !== undefined
          ? {
              modelAllowList:
                patch.modelAllowList === null
                  ? Prisma.DbNull
                  : (patch.modelAllowList as Prisma.InputJsonValue),
            }
          : {}),
        ...(patch.cloudConfig !== undefined
          ? { cloudConfig: patch.cloudConfig as Prisma.InputJsonValue }
          : {}),
        ...(patch.identitySummary !== undefined
          ? { identitySummary: patch.identitySummary }
          : {}),
        ...(patch.expiresAt !== undefined
          ? { expiresAt: patch.expiresAt }
          : {}),
        ...(patch.lastVerifiedAt !== undefined
          ? { lastVerifiedAt: patch.lastVerifiedAt }
          : {}),
        ...(patch.disconnectedAt !== undefined
          ? { disconnectedAt: patch.disconnectedAt }
          : {}),
        ...(patch.credentialVersion !== undefined
          ? { credentialVersion: patch.credentialVersion }
          : {}),
      },
    });
    return toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.assistantModelConnection.deleteMany({
      where: { id, userId },
    });
    return result.count > 0;
  }

  async listByProvider(
    userId: string,
    providerId: string,
  ): Promise<ConnectionRecord[]> {
    const rows = await this.prisma.assistantModelConnection.findMany({
      where: { userId, providerId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toRecord);
  }

  async countByProvider(userId: string, providerId: string): Promise<number> {
    return this.prisma.assistantModelConnection.count({
      where: { userId, providerId },
    });
  }

  async updateCredentialState(
    id: string,
    patch: {
      status?: ModelConnectionStatus;
      expiresAt?: Date | null;
      lastVerifiedAt?: Date | null;
      disconnectedAt?: Date | null;
      identitySummary?: string | null;
      credentialVersion?: number;
    },
  ): Promise<ConnectionRecord | null> {
    const row = await this.prisma.assistantModelConnection.update({
      where: { id },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.expiresAt !== undefined
          ? { expiresAt: patch.expiresAt }
          : {}),
        ...(patch.lastVerifiedAt !== undefined
          ? { lastVerifiedAt: patch.lastVerifiedAt }
          : {}),
        ...(patch.disconnectedAt !== undefined
          ? { disconnectedAt: patch.disconnectedAt }
          : {}),
        ...(patch.identitySummary !== undefined
          ? { identitySummary: patch.identitySummary }
          : {}),
        ...(patch.credentialVersion !== undefined
          ? { credentialVersion: patch.credentialVersion }
          : {}),
      },
    });
    return toRecord(row);
  }
}

function toRecord(row: {
  id: string;
  providerId: string;
  userId: string;
  displayName: string;
  authMethod: string;
  status: string;
  modelAllowList: Prisma.JsonValue | null;
  cloudConfig: Prisma.JsonValue | null;
  identitySummary: string | null;
  credentialVersion: number;
  expiresAt: Date | null;
  lastVerifiedAt: Date | null;
  disconnectedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): ConnectionRecord {
  return {
    id: row.id,
    providerId: row.providerId,
    userId: row.userId,
    displayName: row.displayName,
    authMethod: row.authMethod as ModelAuthMethod,
    status: row.status as ModelConnectionStatus,
    modelAllowList: Array.isArray(row.modelAllowList)
      ? (row.modelAllowList as string[])
      : null,
    cloudConfig: parseCloudConfig(row.cloudConfig) ?? {},
    identitySummary: row.identitySummary,
    credentialVersion: row.credentialVersion,
    expiresAt: row.expiresAt,
    lastVerifiedAt: row.lastVerifiedAt,
    disconnectedAt: row.disconnectedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
