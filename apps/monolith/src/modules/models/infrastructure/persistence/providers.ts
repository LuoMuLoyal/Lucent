import { Injectable } from '@nestjs/common';
import { PrismaService, toJsonValue } from '../../../../prisma/index.js';
import type { AssistantModelProvider } from '../../../../common/contracts/prisma.js';
import {
  isModelProtocol,
  type ModelProtocol,
} from '../../domain/shared/model-values.js';
import {
  parseProviderConfig,
  type ProviderPatch,
  type ProviderRecord,
  type ProviderWrite,
  type StoredCursor,
} from '../../domain/provider/provider.js';
import { ProviderRepository } from '../../domain/provider/providers.js';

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
    const rows = await this.prisma.orm.AssistantModelProvider.where({ userId })
      .orderBy([
        (provider) => provider.createdAt.asc(),
        (provider) => provider.id.asc(),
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

  async findOwned(userId: string, id: string): Promise<ProviderRecord | null> {
    const row = await this.prisma.orm.AssistantModelProvider.where({
      id,
      userId,
    }).first();
    return row == null ? null : toRecord(row);
  }

  async create(input: ProviderWrite): Promise<ProviderRecord> {
    const row = await this.prisma.orm.AssistantModelProvider.create({
      userId: input.userId,
      templateKey: input.templateKey,
      templateVersion: input.templateVersion,
      displayName: input.displayName,
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      config: toJsonValue(input.config),
      credentialHeaderNames: [...input.credentialHeaderNames],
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
    const row = await this.prisma.orm.AssistantModelProvider.where({
      id,
    }).updateFirst((provider, { fns }) => ({
      ...(patch.displayName !== undefined
        ? { displayName: patch.displayName }
        : {}),
      ...(patch.protocol !== undefined ? { protocol: patch.protocol } : {}),
      ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
      ...(patch.config !== undefined
        ? { config: toJsonValue(patch.config) }
        : {}),
      ...(patch.credentialHeaderNames !== undefined
        ? { credentialHeaderNames: [...patch.credentialHeaderNames] }
        : {}),
      configVersion: fns.raw`${provider.configVersion} + 1`.returns(
        'pg/int4@1',
      ),
    }));
    return row == null ? null : toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const deleted = await this.prisma.orm.AssistantModelProvider.where({
      id,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }
}

function toRecord(row: AssistantModelProvider): ProviderRecord {
  return {
    id: row.id,
    userId: row.userId,
    templateKey: row.templateKey,
    templateVersion: row.templateVersion,
    displayName: row.displayName,
    protocol: toProtocol(row.protocol),
    baseUrl: row.baseUrl,
    config: parseProviderConfig(row.config) ?? {},
    credentialHeaderNames: stringList(row.credentialHeaderNames),
    configVersion: row.configVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toProtocol(value: string | null): ModelProtocol | null {
  if (value == null || !isModelProtocol(value)) return null;
  return value;
}

function stringList(
  value: AssistantModelProvider['credentialHeaderNames'],
): string[] {
  return [...value];
}
