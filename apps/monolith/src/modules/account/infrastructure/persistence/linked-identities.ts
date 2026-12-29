import { Injectable } from '@nestjs/common';

import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { LucentDb } from '../../../../prisma/index.js';
import type { Account } from '../../../../common/contracts/prisma.js';
import { CREDENTIAL_PROVIDER_ID } from '../../../auth/index.js';
import {
  IdentityUnlinkRejected,
  LinkedIdentities,
  type LinkedIdentityRow,
  type TransactionScope,
} from '../../application/ports/linked-identities.js';

type AuthOrm = LucentDb['orm']['public'];

/**
 * `LinkedIdentities` 端口的 Prisma 实现。
 *
 * ## 事务边界的归属
 *
 * `unlinkInTransaction` 自己开 `db.transaction` 并把 `tx` 作为不透明
 * `TransactionScope` 传给 `hasPassword` 回调——**跨上下文读仍在同一事务里**，
 * 这是 `account.unlinkIdentity` 的既有约束（见 `application/use_cases/account.ts`
 * 里关于「一个事务只改一个聚合」的债务说明）。
 */
@Injectable()
export class PrismaLinkedIdentities extends LinkedIdentities {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async listForUser(userId: string): Promise<LinkedIdentityRow[]> {
    try {
      const rows = await this.linkedAccounts(this.prisma.orm, userId)
        .orderBy((account) => account.createdAt.asc())
        .all();
      return rows.map(toLinkedIdentityRow);
    } catch (error) {
      throw infraFailure(error, 'Failed to load linked identities');
    }
  }

  async listForUserInTransaction(
    scope: TransactionScope,
    userId: string,
  ): Promise<LinkedIdentityRow[]> {
    const rows = await this.linkedAccounts(this.ormOf(scope), userId).all();
    return rows.map(toLinkedIdentityRow);
  }

  async unlinkInTransaction(input: {
    userId: string;
    identityId: string;
    hasPassword: (scope: TransactionScope) => Promise<boolean>;
  }): Promise<void> {
    try {
      await this.prisma.db.transaction(async (tx) => {
        // 事务内重查：并发事务可能刚加了凭据、或刚删掉最后一个社交身份。
        const stillHasPassword = await input.hasPassword(tx);
        const remaining = await this.linkedAccounts(
          tx.orm.public,
          input.userId,
        ).all();

        const target = remaining.find((item) => item.id === input.identityId);
        if (!target) {
          throw new IdentityUnlinkRejected('not-found');
        }
        if (!stillHasPassword && remaining.length <= 1) {
          throw new IdentityUnlinkRejected('last-identity');
        }

        const deleted = await this.linkedAccounts(tx.orm.public, input.userId)
          .where({ id: input.identityId })
          .deleteAndCount();
        if (deleted === 0) {
          throw new IdentityUnlinkRejected('not-found');
        }
      });
    } catch (error) {
      // 规则拒绝原样上抛（用例据此映射），基础设施故障折成依赖故障。
      if (error instanceof IdentityUnlinkRejected) throw error;
      throw infraFailure(error, 'Failed to unlink identity');
    }
  }

  private linkedAccounts(orm: AuthOrm, userId: string) {
    return orm.Account.where({ userId }).where((account) =>
      account.providerId.neq(CREDENTIAL_PROVIDER_ID),
    );
  }

  private ormOf(scope: TransactionScope): AuthOrm {
    return (scope as Pick<LucentDb, 'orm'>).orm.public;
  }
}

function toLinkedIdentityRow(row: Account): LinkedIdentityRow {
  return {
    id: row.id,
    providerId: row.providerId,
    providerEmail: row.providerEmail,
    providerEmailVerifiedAt: row.providerEmailVerifiedAt,
    createdAt: row.createdAt,
  };
}

function infraFailure(error: unknown, context: string): Error {
  return new DomainFailureException(
    createDomainFailure({
      kind: 'dependency',
      code: 'DEPENDENCY_UNAVAILABLE',
      detail: context,
      cause: error,
    }),
  );
}
