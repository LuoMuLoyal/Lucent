import { Injectable } from '@nestjs/common';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
  CredentialRepository,
  type CredentialPayloadKind,
  type CredentialRecord,
  type CredentialRefreshLease,
  type CredentialWrite,
  type SealedBox,
} from '../../domain/credential/credential.js';

@Injectable()
export class PrismaModelCredentials extends CredentialRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async readByConnection(
    userId: string,
    connectionId: string,
  ): Promise<CredentialRecord | null> {
    const row = await this.prisma.assistantModelCredential.findFirst({
      where: { connectionId, userId },
    });
    return row == null ? null : toRecord(row);
  }

  async upsert(input: CredentialWrite): Promise<CredentialRecord> {
    const row = await this.prisma.assistantModelCredential.upsert({
      where: { connectionId: input.connectionId },
      create: {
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
      update: {
        cipher: asBytes(input.sealed.cipher),
        iv: asBytes(input.sealed.iv),
        tag: asBytes(input.sealed.tag),
        kind: input.kind,
        tokenType: input.tokenType,
        scopes: [...input.scopes],
        keyVersion: input.keyVersion,
        version: { increment: 1 },
        expiresAt: input.expiresAt,
        refreshedAt: input.refreshedAt,
        revokedAt: null,
      },
    });
    return toRecord(row);
  }

  async delete(userId: string, connectionId: string): Promise<boolean> {
    const result = await this.prisma.assistantModelCredential.deleteMany({
      where: { connectionId, userId },
    });
    return result.count > 0;
  }

  async revoke(userId: string, connectionId: string): Promise<boolean> {
    const result = await this.prisma.assistantModelCredential.updateMany({
      where: { connectionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count > 0;
  }

  async acquireRefreshLease(
    userId: string,
    connectionId: string,
    lease: CredentialRefreshLease,
    leaseMs: number,
  ): Promise<CredentialRecord | null> {
    const now = new Date();
    const updated = await this.prisma.assistantModelCredential.updateMany({
      where: {
        connectionId,
        userId,
        version: lease.expectedVersion,
        revokedAt: null,
        OR: [{ leaseToken: null }, { leaseExpiresAt: { lt: now } }],
      },
      data: {
        leaseToken: lease.leaseToken,
        leaseExpiresAt: new Date(lease.acquiredAt.getTime() + leaseMs),
      },
    });
    if (updated.count === 0) return null;
    return this.readByConnection(userId, connectionId);
  }

  async releaseRefreshLease(
    userId: string,
    connectionId: string,
    leaseToken: string,
  ): Promise<void> {
    await this.prisma.assistantModelCredential.updateMany({
      where: { connectionId, userId, leaseToken },
      data: { leaseToken: null, leaseExpiresAt: null },
    });
  }

  async replaceIfVersion(
    userId: string,
    connectionId: string,
    expectedVersion: number,
    input: CredentialWrite,
  ): Promise<CredentialRecord | null> {
    const updated = await this.prisma.assistantModelCredential.updateMany({
      where: {
        connectionId,
        userId,
        version: expectedVersion,
        revokedAt: null,
      },
      data: {
        cipher: asBytes(input.sealed.cipher),
        iv: asBytes(input.sealed.iv),
        tag: asBytes(input.sealed.tag),
        kind: input.kind,
        tokenType: input.tokenType,
        scopes: [...input.scopes],
        keyVersion: input.keyVersion,
        expiresAt: input.expiresAt,
        refreshedAt: input.refreshedAt,
        version: { increment: 1 },
        leaseToken: null,
        leaseExpiresAt: null,
      },
    });
    if (updated.count === 0) return null;
    return this.readByConnection(userId, connectionId);
  }
}

function asBytes(value: Buffer): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(value);
}

function toRecord(row: {
  connectionId: string;
  userId: string;
  cipher: Uint8Array;
  iv: Uint8Array;
  tag: Uint8Array;
  kind: string;
  tokenType: string | null;
  scopes: string[];
  keyVersion: number;
  version: number;
  expiresAt: Date | null;
  refreshedAt: Date | null;
  revokedAt: Date | null;
  updatedAt: Date;
}): CredentialRecord {
  const sealed: SealedBox = {
    cipher: Buffer.from(row.cipher),
    iv: Buffer.from(row.iv),
    tag: Buffer.from(row.tag),
  };
  return {
    connectionId: row.connectionId,
    userId: row.userId,
    sealed,
    kind: row.kind as CredentialPayloadKind,
    tokenType: row.tokenType,
    scopes: row.scopes,
    keyVersion: row.keyVersion,
    version: row.version,
    expiresAt: row.expiresAt,
    refreshedAt: row.refreshedAt,
    revokedAt: row.revokedAt,
    updatedAt: row.updatedAt,
  };
}

export type { Prisma };
