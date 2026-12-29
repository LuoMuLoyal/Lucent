import { Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { AssistantModelCredential } from '../../../../common/contracts/prisma.js';
import {
  CredentialRepository,
  type CredentialPayloadKind,
  type CredentialRecord,
  type CredentialRefreshLease,
  type CredentialWrite,
  type SealedBox,
} from '../../domain/credential/credential.js';

const UPSERT_ATTEMPTS = 3;

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? error.code : undefined;
  const sqlState = 'sqlState' in error ? error.sqlState : undefined;
  return code === '23505' || sqlState === '23505';
}

const CREDENTIAL_KINDS = [
  'api_key',
  'oauth_tokens',
  'cloud_credentials',
  'service_account',
  'workload_identity',
] as const satisfies readonly CredentialPayloadKind[];

@Injectable()
export class PrismaModelCredentials extends CredentialRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async readByConnection(
    userId: string,
    connectionId: string,
  ): Promise<CredentialRecord | null> {
    const row = await this.prisma.orm.AssistantModelCredential.where({
      connectionId,
      userId,
    }).first();
    return row == null ? null : toRecord(row);
  }

  async upsert(input: CredentialWrite): Promise<CredentialRecord> {
    let lastConflict: unknown;
    for (let attempt = 0; attempt < UPSERT_ATTEMPTS; attempt += 1) {
      const existing = await this.prisma.orm.AssistantModelCredential.where({
        connectionId: input.connectionId,
      }).first();
      if (existing == null) {
        try {
          const created = await this.prisma.orm.AssistantModelCredential.create(
            {
              connectionId: input.connectionId,
              userId: input.userId,
              cipher: asBytes(input.sealed.cipher),
              iv: asBytes(input.sealed.iv),
              tag: asBytes(input.sealed.tag),
              kind: input.kind,
              tokenType: input.tokenType,
              scopes: [...input.scopes],
              keyVersion: input.keyVersion,
              version: 1,
              expiresAt: input.expiresAt,
              refreshedAt: input.refreshedAt,
            },
          );
          return toRecord(created);
        } catch (error) {
          if (isUniqueViolation(error)) {
            lastConflict = error;
            continue;
          }
          throw error;
        }
      }
      const row = await this.prisma.orm.AssistantModelCredential.where({
        connectionId: input.connectionId,
      }).updateFirst((credential, { fns }) => ({
        cipher: asBytes(input.sealed.cipher),
        iv: asBytes(input.sealed.iv),
        tag: asBytes(input.sealed.tag),
        kind: input.kind,
        tokenType: input.tokenType,
        scopes: [...input.scopes],
        keyVersion: input.keyVersion,
        version: fns.raw`${credential.version} + 1`.returns('pg/int4@1'),
        expiresAt: input.expiresAt,
        refreshedAt: input.refreshedAt,
        revokedAt: null,
      }));
      if (row != null) {
        return toRecord(row);
      }
    }
    throw new DomainFailureException(
      createDomainFailure({
        kind: 'conflict',
        code: 'RESOURCE_CONFLICT',
        detail: 'Model credential upsert lost repeated concurrent creates.',
        cause: lastConflict,
      }),
    );
  }

  async delete(userId: string, connectionId: string): Promise<boolean> {
    const deleted = await this.prisma.orm.AssistantModelCredential.where({
      connectionId,
      userId,
    }).deleteAndCount();
    return deleted > 0;
  }

  async revoke(userId: string, connectionId: string): Promise<boolean> {
    const updated = await this.prisma.orm.AssistantModelCredential.where({
      connectionId,
      userId,
      revokedAt: null,
    }).updateAndCount({ revokedAt: new Date() });
    return updated > 0;
  }

  async acquireRefreshLease(
    userId: string,
    connectionId: string,
    lease: CredentialRefreshLease,
    leaseMs: number,
  ): Promise<CredentialRecord | null> {
    const now = new Date();
    const updated = await this.prisma.orm.AssistantModelCredential.where({
      connectionId,
      userId,
      version: lease.expectedVersion,
      revokedAt: null,
    })
      .where((credential) =>
        or(credential.leaseToken.isNull(), credential.leaseExpiresAt.lt(now)),
      )
      .updateAndCount({
        leaseToken: lease.leaseToken,
        leaseExpiresAt: new Date(lease.acquiredAt.getTime() + leaseMs),
      });
    if (updated === 0) return null;
    return this.readByConnection(userId, connectionId);
  }

  async releaseRefreshLease(
    userId: string,
    connectionId: string,
    leaseToken: string,
  ): Promise<void> {
    await this.prisma.orm.AssistantModelCredential.where({
      connectionId,
      userId,
      leaseToken,
    }).updateAndCount({ leaseToken: null, leaseExpiresAt: null });
  }

  async replaceIfVersion(
    userId: string,
    connectionId: string,
    expectedVersion: number,
    input: CredentialWrite,
  ): Promise<CredentialRecord | null> {
    const updated = await this.prisma.orm.AssistantModelCredential.where({
      connectionId,
      userId,
      version: expectedVersion,
      revokedAt: null,
    }).updateAndCount((credential, { fns }) => ({
      cipher: asBytes(input.sealed.cipher),
      iv: asBytes(input.sealed.iv),
      tag: asBytes(input.sealed.tag),
      kind: input.kind,
      tokenType: input.tokenType,
      scopes: [...input.scopes],
      keyVersion: input.keyVersion,
      expiresAt: input.expiresAt,
      refreshedAt: input.refreshedAt,
      version: fns.raw`${credential.version} + 1`.returns('pg/int4@1'),
      leaseToken: null,
      leaseExpiresAt: null,
    }));
    if (updated === 0) return null;
    return this.readByConnection(userId, connectionId);
  }
}

function asBytes(value: Buffer): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(value);
}

function toRecord(row: AssistantModelCredential): CredentialRecord {
  const sealed: SealedBox = {
    cipher: Buffer.from(row.cipher),
    iv: Buffer.from(row.iv),
    tag: Buffer.from(row.tag),
  };
  return {
    connectionId: row.connectionId,
    userId: row.userId,
    sealed,
    kind: requireKind(row.kind),
    tokenType: row.tokenType,
    scopes: stringList(row.scopes),
    keyVersion: row.keyVersion,
    version: row.version,
    expiresAt: row.expiresAt,
    refreshedAt: row.refreshedAt,
    revokedAt: row.revokedAt,
    updatedAt: row.updatedAt,
  };
}

function stringList(value: AssistantModelCredential['scopes']): string[] {
  return [...value];
}

function isCredentialKind(value: string): value is CredentialPayloadKind {
  return (CREDENTIAL_KINDS as readonly string[]).includes(value);
}

function requireKind(value: string): CredentialPayloadKind {
  if (isCredentialKind(value)) return value;
  throw new DomainFailureException(
    createDomainFailure({
      kind: 'internal',
      code: 'INTERNAL_ERROR',
      detail: 'Stored credential kind is not a known kind',
    }),
  );
}
