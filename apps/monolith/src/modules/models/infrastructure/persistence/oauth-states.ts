import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
  OAuthStateRepository,
  type OAuthAttemptStatus,
  type OAuthFlowType,
  type OAuthStatePatch,
  type OAuthStateRecord,
  type OAuthStateWrite,
} from '../../domain/oauth/oauth-state.js';
import type { StoredCursor } from '../../domain/provider/provider.js';

function cursorWhere(
  cursor: StoredCursor | null,
): Prisma.AssistantModelOAuthStateWhereInput {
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
export class PrismaOAuthStates extends OAuthStateRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(input: OAuthStateWrite): Promise<OAuthStateRecord> {
    const row = await this.prisma.assistantModelOAuthState.create({
      data: {
        id: input.id,
        userId: input.userId,
        providerId: input.providerId,
        connectionId: input.connectionId,
        flowType: input.flowType,
        stateHash: input.stateHash,
        redirectUri: input.redirectUri,
        scopes: [...input.scopes],
        authorizationUrl: input.authorizationUrl,
        verificationUri: input.verificationUri,
        userCode: input.userCode,
        intervalSeconds: input.intervalSeconds,
        secretCipher: asBytesOrNull(input.sealedSecret?.cipher),
        secretIv: asBytesOrNull(input.sealedSecret?.iv),
        secretTag: asBytesOrNull(input.sealedSecret?.tag),
        expiresAt: input.expiresAt,
      },
    });
    return toRecord(row);
  }

  async findOwnedAttempt(
    userId: string,
    id: string,
  ): Promise<OAuthStateRecord | null> {
    const row = await this.prisma.assistantModelOAuthState.findFirst({
      where: { id, userId },
    });
    return row == null ? null : toRecord(row);
  }

  async findByStateHash(stateHash: string): Promise<OAuthStateRecord | null> {
    const row = await this.prisma.assistantModelOAuthState.findUnique({
      where: { stateHash },
    });
    return row == null ? null : toRecord(row);
  }

  async consume(
    id: string,
    status: OAuthAttemptStatus,
  ): Promise<OAuthStateRecord | null> {
    const updated = await this.prisma.assistantModelOAuthState.updateMany({
      where: { id, status: 'pending', usedAt: null },
      data: { status, usedAt: new Date() },
    });
    if (updated.count === 0) return null;
    const row = await this.prisma.assistantModelOAuthState.findUnique({
      where: { id },
    });
    return row == null ? null : toRecord(row);
  }

  async update(
    id: string,
    patch: OAuthStatePatch,
  ): Promise<OAuthStateRecord | null> {
    const exists = await this.prisma.assistantModelOAuthState.findUnique({
      where: { id },
    });
    if (exists == null) return null;
    const row = await this.prisma.assistantModelOAuthState.update({
      where: { id },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.authorizationUrl !== undefined
          ? { authorizationUrl: patch.authorizationUrl }
          : {}),
        ...(patch.verificationUri !== undefined
          ? { verificationUri: patch.verificationUri }
          : {}),
        ...(patch.userCode !== undefined ? { userCode: patch.userCode } : {}),
        ...(patch.intervalSeconds !== undefined
          ? { intervalSeconds: patch.intervalSeconds }
          : {}),
        ...(patch.errorCode !== undefined
          ? { errorCode: patch.errorCode }
          : {}),
        ...(patch.usedAt !== undefined ? { usedAt: patch.usedAt } : {}),
        ...(patch.sealedSecret !== undefined
          ? {
              secretCipher: asBytesOrNull(patch.sealedSecret?.cipher),
              secretIv: asBytesOrNull(patch.sealedSecret?.iv),
              secretTag: asBytesOrNull(patch.sealedSecret?.tag),
            }
          : {}),
      },
    });
    return toRecord(row);
  }

  async deleteExpired(before: Date): Promise<number> {
    const result = await this.prisma.assistantModelOAuthState.deleteMany({
      where: { expiresAt: { lt: before } },
    });
    return result.count;
  }

  async listByConnection(
    userId: string,
    connectionId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<OAuthStateRecord[]> {
    const rows = await this.prisma.assistantModelOAuthState.findMany({
      where: { userId, connectionId, ...cursorWhere(cursor) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit + 1,
    });
    return rows.map(toRecord);
  }
}

function asBytesOrNull(
  value: Buffer | undefined,
): Uint8Array<ArrayBuffer> | null {
  return value == null ? null : Uint8Array.from(value);
}

function toRecord(row: {
  id: string;
  userId: string;
  providerId: string;
  connectionId: string;
  flowType: string;
  status: string;
  stateHash: string | null;
  redirectUri: string | null;
  scopes: string[];
  authorizationUrl: string | null;
  verificationUri: string | null;
  userCode: string | null;
  intervalSeconds: number | null;
  secretCipher: Uint8Array | null;
  secretIv: Uint8Array | null;
  secretTag: Uint8Array | null;
  errorCode: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): OAuthStateRecord {
  return {
    id: row.id,
    userId: row.userId,
    providerId: row.providerId,
    connectionId: row.connectionId,
    flowType: row.flowType as OAuthFlowType,
    status: row.status as OAuthAttemptStatus,
    stateHash: row.stateHash,
    redirectUri: row.redirectUri,
    scopes: row.scopes,
    authorizationUrl: row.authorizationUrl,
    verificationUri: row.verificationUri,
    userCode: row.userCode,
    intervalSeconds: row.intervalSeconds,
    sealedSecret:
      row.secretCipher != null && row.secretIv != null && row.secretTag != null
        ? {
            cipher: Buffer.from(row.secretCipher),
            iv: Buffer.from(row.secretIv),
            tag: Buffer.from(row.secretTag),
          }
        : null,
    errorCode: row.errorCode,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
