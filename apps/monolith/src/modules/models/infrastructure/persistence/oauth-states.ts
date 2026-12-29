import { Injectable } from '@nestjs/common';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { AssistantModelOAuthState } from '../../../../common/contracts/prisma.js';
import {
  OAUTH_ATTEMPT_STATUSES,
  OAUTH_FLOW_TYPES,
  OAuthStateRepository,
  type OAuthAttemptStatus,
  type OAuthFlowType,
  type OAuthStatePatch,
  type OAuthStateRecord,
  type OAuthStateWrite,
} from '../../domain/oauth/oauth-state.js';
import type { StoredCursor } from '../../domain/provider/provider.js';

@Injectable()
export class PrismaOAuthStates extends OAuthStateRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async create(input: OAuthStateWrite): Promise<OAuthStateRecord> {
    const row = await this.prisma.orm.AssistantModelOAuthState.create({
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
    });
    return toRecord(row);
  }

  async findOwnedAttempt(
    userId: string,
    id: string,
  ): Promise<OAuthStateRecord | null> {
    const row = await this.prisma.orm.AssistantModelOAuthState.where({
      id,
      userId,
    }).first();
    return row == null ? null : toRecord(row);
  }

  async findByStateHash(stateHash: string): Promise<OAuthStateRecord | null> {
    const row = await this.prisma.orm.AssistantModelOAuthState.where({
      stateHash,
    }).first();
    return row == null ? null : toRecord(row);
  }

  async consume(
    id: string,
    status: OAuthAttemptStatus,
  ): Promise<OAuthStateRecord | null> {
    const updated = await this.prisma.orm.AssistantModelOAuthState.where({
      id,
      status: 'pending',
      usedAt: null,
    }).updateAndCount({ status, usedAt: new Date() });
    if (updated === 0) return null;
    const row = await this.prisma.orm.AssistantModelOAuthState.where({
      id,
    }).first();
    return row == null ? null : toRecord(row);
  }

  async update(
    id: string,
    patch: OAuthStatePatch,
  ): Promise<OAuthStateRecord | null> {
    const exists = await this.prisma.orm.AssistantModelOAuthState.where({
      id,
    }).first();
    if (exists == null) return null;
    const row = await this.prisma.orm.AssistantModelOAuthState.where({
      id,
    }).updateFirst({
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
      ...(patch.errorCode !== undefined ? { errorCode: patch.errorCode } : {}),
      ...(patch.usedAt !== undefined ? { usedAt: patch.usedAt } : {}),
      ...(patch.sealedSecret !== undefined
        ? {
            secretCipher: asBytesOrNull(patch.sealedSecret?.cipher),
            secretIv: asBytesOrNull(patch.sealedSecret?.iv),
            secretTag: asBytesOrNull(patch.sealedSecret?.tag),
          }
        : {}),
    });
    return row == null ? null : toRecord(row);
  }

  async deleteExpired(before: Date): Promise<number> {
    return this.prisma.orm.AssistantModelOAuthState.where((state) =>
      state.expiresAt.lt(before),
    ).deleteAndCount();
  }

  async listByConnection(
    userId: string,
    connectionId: string,
    limit: number,
    cursor: StoredCursor | null,
  ): Promise<OAuthStateRecord[]> {
    const rows = await this.prisma.orm.AssistantModelOAuthState.where({
      userId,
      connectionId,
    })
      .orderBy([(state) => state.createdAt.asc(), (state) => state.id.asc()])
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
}

function asBytesOrNull(
  value: Buffer | undefined,
): Uint8Array<ArrayBuffer> | null {
  return value == null ? null : Uint8Array.from(value);
}

function toRecord(row: AssistantModelOAuthState): OAuthStateRecord {
  return {
    id: row.id,
    userId: row.userId,
    providerId: row.providerId,
    connectionId: row.connectionId,
    flowType: requireFlowType(row.flowType),
    status: requireStatus(row.status),
    stateHash: row.stateHash,
    redirectUri: row.redirectUri,
    scopes: stringList(row.scopes),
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

function stringList(value: AssistantModelOAuthState['scopes']): string[] {
  return [...value];
}

function isOAuthFlowType(value: string): value is OAuthFlowType {
  return (OAUTH_FLOW_TYPES as readonly string[]).includes(value);
}

function isOAuthAttemptStatus(value: string): value is OAuthAttemptStatus {
  return (OAUTH_ATTEMPT_STATUSES as readonly string[]).includes(value);
}

function requireFlowType(value: string): OAuthFlowType {
  if (isOAuthFlowType(value)) return value;
  throw storedValueFailure('OAuth flow type');
}

function requireStatus(value: string): OAuthAttemptStatus {
  if (isOAuthAttemptStatus(value)) return value;
  throw storedValueFailure('OAuth attempt status');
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
