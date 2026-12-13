import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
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

const credentialPresence = {
  credential: { select: { connectorId: true } },
} as const;

@Injectable()
export class PrismaConnectors extends ConnectorRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async list(userId: string, limit: number): Promise<ConnectorRecord[]> {
    const rows = await this.prisma.userConnector.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      take: limit,
      include: credentialPresence,
    });
    return rows.map(toRecord);
  }

  async listEnabled(userId: string, limit: number): Promise<ConnectorRecord[]> {
    const rows = await this.prisma.userConnector.findMany({
      where: { userId, enabled: true },
      orderBy: { createdAt: 'asc' },
      take: limit,
      include: credentialPresence,
    });
    return rows.map(toRecord);
  }

  async count(userId: string): Promise<number> {
    return this.prisma.userConnector.count({ where: { userId } });
  }

  async findOwned(userId: string, id: string): Promise<ConnectorRecord | null> {
    const row = await this.prisma.userConnector.findFirst({
      where: { id, userId },
      include: credentialPresence,
    });
    return row == null ? null : toRecord(row);
  }

  async findBySlug(
    userId: string,
    slug: string,
  ): Promise<ConnectorRecord | null> {
    const row = await this.prisma.userConnector.findUnique({
      where: { userId_slug: { userId, slug } },
      include: credentialPresence,
    });
    return row == null ? null : toRecord(row);
  }

  async create(input: ConnectorWrite): Promise<ConnectorRecord> {
    try {
      const row = await this.prisma.userConnector.create({
        data: {
          userId: input.userId,
          slug: input.slug,
          displayName: input.displayName,
          transport: input.transport,
          url: input.url,
          staticHeaders:
            input.staticHeaders == null
              ? Prisma.DbNull
              : (input.staticHeaders as Prisma.InputJsonValue),
          authMode: input.authMode,
          tokenIn: input.tokenIn,
          tokenName: input.tokenName,
          toolAllowList:
            input.toolAllowList == null
              ? Prisma.DbNull
              : (input.toolAllowList as unknown as Prisma.InputJsonValue),
          toolDenyList:
            input.toolDenyList == null
              ? Prisma.DbNull
              : (input.toolDenyList as unknown as Prisma.InputJsonValue),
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
        },
        include: credentialPresence,
      });
      return toRecord(row);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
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
    const row = await this.prisma.userConnector.update({
      where: { id },
      data: {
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
        ...(patch.lastError !== undefined
          ? { lastError: patch.lastError }
          : {}),
        ...(patch.lastProbedAt !== undefined
          ? { lastProbedAt: patch.lastProbedAt }
          : {}),
        ...(patch.url !== undefined ? { url: patch.url } : {}),
        ...(patch.transport !== undefined
          ? { transport: patch.transport }
          : {}),
        ...(patch.timeoutMs !== undefined
          ? { timeoutMs: patch.timeoutMs }
          : {}),
        ...(patch.toolAllowList !== undefined
          ? {
              toolAllowList:
                patch.toolAllowList == null
                  ? Prisma.DbNull
                  : (patch.toolAllowList as unknown as Prisma.InputJsonValue),
            }
          : {}),
        ...(patch.toolDenyList !== undefined
          ? {
              toolDenyList:
                patch.toolDenyList == null
                  ? Prisma.DbNull
                  : (patch.toolDenyList as unknown as Prisma.InputJsonValue),
            }
          : {}),
      },
      include: credentialPresence,
    });
    return toRecord(row);
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const existing = await this.findOwned(userId, id);
    if (existing == null) return false;
    await this.prisma.userConnector.delete({ where: { id } });
    return true;
  }

  async writeCredential(
    connectorId: string,
    credential: CredentialWrite,
  ): Promise<void> {
    await this.prisma.connectorCredential.upsert({
      where: { connectorId },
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
    const row = await this.prisma.connectorCredential.findUnique({
      where: { connectorId },
    });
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
      scopes: row.scopes,
    };
  }

  async replaceTools(
    connectorId: string,
    tools: readonly CachedToolRecord[],
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.connectorToolCache.deleteMany({ where: { connectorId } }),
      this.prisma.connectorToolCache.createMany({
        data: tools.map((tool) => ({
          connectorId,
          remoteName: tool.remoteName,
          description: tool.description,
          inputSchema: tool.inputSchema as Prisma.InputJsonValue,
          hash: tool.hash,
          fetchedAt: tool.fetchedAt,
        })),
      }),
    ]);
  }

  async listTools(connectorId: string): Promise<CachedToolRecord[]> {
    const rows = await this.prisma.connectorToolCache.findMany({
      where: { connectorId },
      orderBy: { remoteName: 'asc' },
    });
    return rows.map((row) => ({
      remoteName: row.remoteName,
      description: row.description,
      inputSchema: asRecord(row.inputSchema),
      hash: row.hash,
      fetchedAt: row.fetchedAt,
    }));
  }
}

type ConnectorRow = {
  id: string;
  userId: string;
  slug: string;
  displayName: string;
  transport: string;
  url: string;
  staticHeaders: Prisma.JsonValue | null;
  authMode: string;
  tokenIn: string;
  tokenName: string;
  enabled: boolean;
  toolAllowList: Prisma.JsonValue | null;
  toolDenyList: Prisma.JsonValue | null;
  requireConfirm: boolean;
  timeoutMs: number | null;
  oauthAuthorizationUrl: string | null;
  oauthTokenUrl: string | null;
  oauthClientId: string | null;
  oauthScopes: string[];
  oauthResource: string | null;
  lastStatus: string;
  lastError: string | null;
  lastProbedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  credential: { connectorId: string } | null;
};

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
    oauthScopes: row.oauthScopes,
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

function asStatus(value: string): ConnectorStatus {
  if (
    value === 'unreachable' ||
    value === 'auth_expired' ||
    value === 'needs_auth'
  ) {
    return value;
  }
  return 'ready';
}

function asStringRecord(
  value: Prisma.JsonValue | null,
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

function asStringList(value: Prisma.JsonValue | null): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === 'string');
}

function asBytes(value: Buffer): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(value);
}

function asBytesOrNull(
  value: Buffer | null | undefined,
): Uint8Array<ArrayBuffer> | null {
  return value == null ? null : asBytes(value);
}

function asRecord(value: Prisma.JsonValue): Record<string, unknown> {
  if (value != null && typeof value === 'object' && !Array.isArray(value)) {
    return value;
  }
  return {};
}
