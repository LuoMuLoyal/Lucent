import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import {
  PrismaService,
  toJsonValue,
  toJsonValueOrNull,
} from '../../../../prisma/index.js';
import type {
  ConnectorCredential,
  ConnectorToolCache,
  UserConnector,
} from '../../../../common/contracts/prisma.js';
import {
  CONNECTOR_STATUSES,
  ConnectorRepository,
  ConnectorSlugConflict,
  type CachedToolRecord,
  type ConnectorAuthMode,
  type ConnectorPatch,
  type ConnectorRecord,
  type ConnectorStatus,
  type ConnectorTokenIn,
  type ConnectorTransport,
  type ConnectorWrite,
  type CredentialRecord,
  type CredentialWrite,
} from '../../domain/connector.js';

@Injectable()
export class PrismaConnectors extends ConnectorRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(userId: string, limit: number): Promise<ConnectorRecord[]> {
    const rows = await this.connectors()
      .where({ userId })
      .orderBy((connector) => connector.createdAt.asc())
      .limit(limit)
      .all();
    return rows.map(toRecord);
  }

  async listEnabled(userId: string, limit: number): Promise<ConnectorRecord[]> {
    const rows = await this.connectors()
      .where({ userId, enabled: true })
      .orderBy((connector) => connector.createdAt.asc())
      .limit(limit)
      .all();
    return rows.map(toRecord);
  }

  async count(userId: string): Promise<number> {
    const counted = await this.prisma.orm.UserConnector.where({
      userId,
    }).aggregate((agg) => ({ n: agg.count() }));
    return counted.n;
  }

  async findOwned(userId: string, id: string): Promise<ConnectorRecord | null> {
    const row = await this.connectors().where({ id, userId }).first();
    return row == null ? null : toRecord(row);
  }

  async findBySlug(
    userId: string,
    slug: string,
  ): Promise<ConnectorRecord | null> {
    const row = await this.connectors().where({ userId, slug }).first();
    return row == null ? null : toRecord(row);
  }

  async create(input: ConnectorWrite): Promise<ConnectorRecord> {
    try {
      const created = await this.prisma.orm.UserConnector.create({
        userId: input.userId,
        slug: input.slug,
        displayName: input.displayName,
        transport: input.transport,
        url: input.url,
        staticHeaders: toJsonValueOrNull(input.staticHeaders),
        authMode: input.authMode,
        tokenIn: input.tokenIn,
        tokenName: input.tokenName,
        toolAllowList: toJsonValueOrNull(input.toolAllowList),
        toolDenyList: toJsonValueOrNull(input.toolDenyList),
        requireConfirm: input.requireConfirm,
        timeoutMs: input.timeoutMs,
        oauthAuthorizationUrl: input.oauthAuthorizationUrl,
        oauthTokenUrl: input.oauthTokenUrl,
        oauthClientId: input.oauthClientId,
        oauthScopes: [...input.oauthScopes],
        oauthResource: input.oauthResource,
        ...(input.lastStatus !== undefined
          ? { lastStatus: input.lastStatus }
          : {}),
      });
      const row = await this.connectors().where({ id: created.id }).first();
      if (row == null) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'internal',
            code: 'INTERNAL_ERROR',
            detail: 'Created connector could not be reloaded',
          }),
        );
      }
      return toRecord(row);
    } catch (error) {
      if (isUniqueConflict(error)) {
        throw new ConnectorSlugConflict();
      }
      throw error;
    }
  }

  async update(
    userId: string,
    id: string,
    patch: ConnectorPatch,
  ): Promise<ConnectorRecord | null> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return null;
    await this.prisma.orm.UserConnector.where({ id }).updateFirst({
      ...(patch.displayName !== undefined
        ? { displayName: patch.displayName }
        : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      ...(patch.requireConfirm !== undefined
        ? { requireConfirm: patch.requireConfirm }
        : {}),
      ...(patch.lastStatus !== undefined
        ? { lastStatus: patch.lastStatus }
        : {}),
      ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
      ...(patch.lastProbedAt !== undefined
        ? { lastProbedAt: patch.lastProbedAt }
        : {}),
      ...(patch.url !== undefined ? { url: patch.url } : {}),
      ...(patch.transport !== undefined ? { transport: patch.transport } : {}),
      ...(patch.timeoutMs !== undefined ? { timeoutMs: patch.timeoutMs } : {}),
      ...(patch.toolAllowList !== undefined
        ? { toolAllowList: toJsonValueOrNull(patch.toolAllowList) }
        : {}),
      ...(patch.toolDenyList !== undefined
        ? { toolDenyList: toJsonValueOrNull(patch.toolDenyList) }
        : {}),
    });
    const row = await this.connectors().where({ id, userId }).first();
    return row == null ? null : toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return false;
    await this.prisma.orm.UserConnector.where({ id }).deleteAndCount();
    return true;
  }

  async writeCredential(
    connectorId: string,
    credential: CredentialWrite,
  ): Promise<void> {
    await this.prisma.orm.ConnectorCredential.upsert({
      conflictOn: ['connectorId'],
      create: {
        connectorId,
        cipher: asBytes(credential.cipher),
        iv: asBytes(credential.iv),
        tag: asBytes(credential.tag),
        refreshCipher: asBytesOrNull(credential.refreshCipher),
        refreshIv: asBytesOrNull(credential.refreshIv),
        refreshTag: asBytesOrNull(credential.refreshTag),
        expiresAt: credential.expiresAt ?? null,
        scopes: [...(credential.scopes ?? [])],
      },
      update: {
        cipher: asBytes(credential.cipher),
        iv: asBytes(credential.iv),
        tag: asBytes(credential.tag),
        refreshCipher: asBytesOrNull(credential.refreshCipher),
        refreshIv: asBytesOrNull(credential.refreshIv),
        refreshTag: asBytesOrNull(credential.refreshTag),
        expiresAt: credential.expiresAt ?? null,
        scopes: [...(credential.scopes ?? [])],
      },
    });
  }

  async readCredential(connectorId: string): Promise<CredentialRecord | null> {
    const row = await this.prisma.orm.ConnectorCredential.where({
      connectorId,
    }).first();
    if (row == null) return null;
    return {
      cipher: Buffer.from(row.cipher),
      iv: Buffer.from(row.iv),
      tag: Buffer.from(row.tag),
      refreshCipher:
        row.refreshCipher == null ? null : Buffer.from(row.refreshCipher),
      refreshIv: row.refreshIv == null ? null : Buffer.from(row.refreshIv),
      refreshTag: row.refreshTag == null ? null : Buffer.from(row.refreshTag),
      expiresAt: row.expiresAt,
      scopes: stringList(row.scopes),
    };
  }

  async replaceTools(
    connectorId: string,
    tools: readonly CachedToolRecord[],
  ): Promise<void> {
    await this.prisma.db.transaction(async (tx) => {
      await tx.orm.public.ConnectorToolCache.where({
        connectorId,
      }).deleteAndCount();
      if (tools.length === 0) return;
      await tx.orm.public.ConnectorToolCache.createAll(
        tools.map((tool) => ({
          connectorId,
          remoteName: tool.remoteName,
          description: tool.description,
          inputSchema: toJsonValue(tool.inputSchema),
          hash: tool.hash,
          fetchedAt: tool.fetchedAt,
        })),
      );
    });
  }

  async listTools(connectorId: string): Promise<CachedToolRecord[]> {
    const rows = await this.prisma.orm.ConnectorToolCache.where({
      connectorId,
    })
      .orderBy((tool) => tool.remoteName.asc())
      .all();
    return rows.map((row) => ({
      remoteName: row.remoteName,
      description: row.description,
      inputSchema: asRecord(row.inputSchema),
      hash: row.hash,
      fetchedAt: row.fetchedAt,
    }));
  }

  private connectors() {
    return this.prisma.orm.UserConnector.include('credential', (credential) =>
      credential.select('connectorId'),
    );
  }
}

type ConnectorRow = UserConnector & {
  credential: Pick<ConnectorCredential, 'connectorId'> | null;
};

function isUniqueConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = 'code' in error ? error.code : undefined;
  const sqlState = 'sqlState' in error ? error.sqlState : undefined;
  return code === '23505' || sqlState === '23505';
}

function toRecord(row: ConnectorRow): ConnectorRecord {
  return {
    id: row.id,
    userId: row.userId,
    slug: row.slug,
    displayName: row.displayName,
    transport: asTransport(row.transport),
    url: row.url,
    staticHeaders: asStringRecord(row.staticHeaders),
    authMode: asAuthMode(row.authMode),
    tokenIn: asTokenIn(row.tokenIn),
    tokenName: row.tokenName,
    enabled: row.enabled,
    toolAllowList: asStringList(row.toolAllowList),
    toolDenyList: asStringList(row.toolDenyList),
    requireConfirm: row.requireConfirm,
    timeoutMs: row.timeoutMs,
    oauthAuthorizationUrl: row.oauthAuthorizationUrl,
    oauthTokenUrl: row.oauthTokenUrl,
    oauthClientId: row.oauthClientId,
    oauthScopes: stringList(row.oauthScopes),
    oauthResource: row.oauthResource,
    lastStatus: asStatus(row.lastStatus),
    lastError: row.lastError,
    lastProbedAt: row.lastProbedAt,
    hasCredential: row.credential != null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function asTransport(value: string): ConnectorTransport {
  return value === 'sse' ? 'sse' : 'streamable-http';
}

function asAuthMode(value: string): ConnectorAuthMode {
  if (value === 'token' || value === 'oauth') return value;
  return 'none';
}

function asTokenIn(value: string): ConnectorTokenIn {
  return value === 'query' ? 'query' : 'header';
}

function isConnectorStatus(value: string): value is ConnectorStatus {
  return (CONNECTOR_STATUSES as readonly string[]).includes(value);
}

function asStatus(value: string): ConnectorStatus {
  return isConnectorStatus(value) ? value : 'ready';
}

function asStringRecord(
  value: UserConnector['staticHeaders'],
): Record<string, string> {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') out[key] = entry;
  }
  return out;
}

function asStringList(value: UserConnector['toolAllowList']): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === 'string');
}

function stringList(value: UserConnector['oauthScopes']): string[] {
  return [...value];
}

function asBytes(value: Buffer): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(value);
}

function asBytesOrNull(
  value: Buffer | null | undefined,
): Uint8Array<ArrayBuffer> | null {
  return value == null ? null : asBytes(value);
}

function asRecord(
  value: ConnectorToolCache['inputSchema'],
): Record<string, unknown> {
  if (value != null && typeof value === 'object' && !Array.isArray(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = entry;
    }
    return out;
  }
  return {};
}
