import { Injectable } from '@nestjs/common';
import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import {
  PrismaService,
  toJsonValue,
  toJsonValueOrNull,
} from '../../../../prisma/index.js';
import type { AssistantModelConnection } from '../../../../common/contracts/prisma.js';
import {
  isConnectionStatus,
  isModelAuthMethod,
  type ModelAuthMethod,
  type ModelConnectionStatus,
} from '../../domain/shared/model-values.js';
import {
  parseCloudConfig,
  type ConnectionPatch,
  type ConnectionRecord,
  type ConnectionWrite,
} from '../../domain/connection/connection.js';
import { ConnectionRepository } from '../../domain/connection/connection.js';
import type { StoredCursor } from '../../domain/provider/provider.js';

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
    const rows = await this.prisma.orm.AssistantModelConnection.where({
      userId,
    })
      .with(optionalFilters({ providerId: providerId ?? undefined }))
      .orderBy([
        (connection) => connection.createdAt.asc(),
        (connection) => connection.id.asc(),
      ])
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

  async findOwned(
    userId: string,
    id: string,
  ): Promise<ConnectionRecord | null> {
    const row = await this.prisma.orm.AssistantModelConnection.where({
      id,
      userId,
    }).first();
    return row == null ? null : toRecord(row);
  }

  async create(input: ConnectionWrite): Promise<ConnectionRecord> {
    const row = await this.prisma.orm.AssistantModelConnection.create({
      providerId: input.providerId,
      userId: input.userId,
      displayName: input.displayName,
      authMethod: input.authMethod,
      status: input.status,
      modelAllowList: toJsonValueOrNull(input.modelAllowList),
      cloudConfig: toJsonValue(input.cloudConfig),
      identitySummary: input.identitySummary,
      expiresAt: input.expiresAt,
      disconnectedAt: input.disconnectedAt,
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
    const row = await this.prisma.orm.AssistantModelConnection.where({
      id,
    }).updateFirst({
      ...(patch.displayName !== undefined
        ? { displayName: patch.displayName }
        : {}),
      ...(patch.authMethod !== undefined
        ? { authMethod: patch.authMethod }
        : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.modelAllowList !== undefined
        ? { modelAllowList: toJsonValueOrNull(patch.modelAllowList) }
        : {}),
      ...(patch.cloudConfig !== undefined
        ? { cloudConfig: toJsonValue(patch.cloudConfig) }
        : {}),
      ...(patch.identitySummary !== undefined
        ? { identitySummary: patch.identitySummary }
        : {}),
      ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
      ...(patch.lastVerifiedAt !== undefined
        ? { lastVerifiedAt: patch.lastVerifiedAt }
        : {}),
      ...(patch.disconnectedAt !== undefined
        ? { disconnectedAt: patch.disconnectedAt }
        : {}),
      ...(patch.credentialVersion !== undefined
        ? { credentialVersion: patch.credentialVersion }
        : {}),
    });
    return row == null ? null : toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const deleted = await this.prisma.orm.AssistantModelConnection.where({
      id,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }

  async listByProvider(
    userId: string,
    providerId: string,
  ): Promise<ConnectionRecord[]> {
    const rows = await this.prisma.orm.AssistantModelConnection.where({
      userId,
      providerId,
    })
      .orderBy([
        (connection) => connection.createdAt.asc(),
        (connection) => connection.id.asc(),
      ])
      .all();
    return rows.map(toRecord);
  }

  async countByProvider(userId: string, providerId: string): Promise<number> {
    const counted = await this.prisma.orm.AssistantModelConnection.where({
      userId,
      providerId,
    }).aggregate((agg) => ({ n: agg.count() }));
    return counted.n;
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
    const row = await this.prisma.orm.AssistantModelConnection.where({
      id,
    }).updateFirst({
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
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
    });
    return row == null ? null : toRecord(row);
  }
}

function toRecord(row: AssistantModelConnection): ConnectionRecord {
  return {
    id: row.id,
    providerId: row.providerId,
    userId: row.userId,
    displayName: row.displayName,
    authMethod: toAuthMethod(row.authMethod),
    status: toStatus(row.status),
    modelAllowList: stringList(row.modelAllowList),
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

function toAuthMethod(value: string): ModelAuthMethod {
  if (isModelAuthMethod(value)) return value;
  throw storedValueFailure('connection auth method');
}

function toStatus(value: string): ModelConnectionStatus {
  if (isConnectionStatus(value)) return value;
  throw storedValueFailure('connection status');
}

function storedValueFailure(label: string): DomainFailureException {
  return new DomainFailureException(
    createDomainFailure({
      kind: 'internal',
      code: 'INTERNAL_ERROR',
      detail: `Stored ${label} is not a known value`,
    }),
  );
}

function stringList(
  value: AssistantModelConnection['modelAllowList'],
): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === 'string');
}
