import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { PrismaService } from '../../../../prisma/index.js';
import type { LucentDb } from '../../../../prisma/index.js';
import { UserStatus } from '../../../../common/contracts/prisma.js';
import {
  Accounts,
  type CreateLocalAccountResult,
  type LocalCredentialAccount,
} from '../../domain/account/accounts.js';
import { toStoredPassword } from '../../domain/account/password-hash.js';
import type { TransactionScope } from '../../domain/account/transaction-scope.js';

/** `providerId` of the local email+password identity. */
export const CREDENTIAL_PROVIDER_ID = 'credential';

/** `issuer` recorded on local email+password identities. */
export const LOCAL_CREDENTIAL_ISSUER = 'local:credential';

type AuthOrm = LucentDb['orm']['public'];

/**
 * `Accounts` 端口的 Prisma 实现。
 *
 * ## 身份层的两条分流
 *
 * 本地凭据身份是**单行** `providerId = 'credential'`（`issuer` 为
 * `local:credential`，`accountId` 即 userId，一个用户至多一条）；每个 OAuth
 * 链接各是一条独立身份行。本类只管前者，OAuth 行由 S4 的
 * `infrastructure/oauth/` 写。
 *
 * ## 事务句柄怎么用
 *
 * 端口签名收的是不透明的 `TransactionScope`；这里在**入口处**做一次 cast
 * 收敛成 Prisma 8 事务客户端。应用层因此不必 import ORM（分层护栏要求）。
 */
@Injectable()
export class PrismaAccounts extends Accounts {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findByEmail(email: string): Promise<LocalCredentialAccount | null> {
    try {
      return await this.loadCredentialAccount({ email });
    } catch (error) {
      throw infraFailure(error, 'Failed to load account by email');
    }
  }

  async findByUserId(userId: string): Promise<LocalCredentialAccount | null> {
    try {
      return await this.loadCredentialAccount({ id: userId });
    } catch (error) {
      throw infraFailure(error, 'Failed to load account by user id');
    }
  }

  /**
   * 建号：`users` + `accounts` 两行，**同一事务**。
   *
   * 邮箱已存在时返回 `{ created: false }` 与既有 userId，不抛错——注册接口
   * 若在这里报「邮箱已占用」，就给了攻击者一个可枚举的差异（反枚举）。
   *
   * 先查后建放在一个事务里，是因为两个并发注册同一邮箱时，唯一索引会让其中
   * 一个失败；事务 + 唯一约束的组合让「查不到就建」这个判断不会出现竞态窗口。
   */
  async createLocalAccount(input: {
    email: string;
    passwordHash: string;
    nickname?: string;
  }): Promise<CreateLocalAccountResult> {
    try {
      return await this.prisma.db.transaction(async (tx) => {
        const existing = await tx.orm.public.User.where({
          email: input.email,
        })
          .select('id')
          .first();
        if (existing !== null) {
          return { userId: existing.id, created: false };
        }

        const user = await tx.orm.public.User.create({
          email: input.email,
          ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
        });
        await tx.orm.public.UserProfile.create({ userId: user.id });
        await tx.orm.public.Account.create({
          id: randomUUID(),
          userId: user.id,
          issuer: LOCAL_CREDENTIAL_ISSUER,
          providerId: CREDENTIAL_PROVIDER_ID,
          accountId: user.id,
          password: input.passwordHash,
        });

        return { userId: user.id, created: true };
      });
    } catch (error) {
      throw infraFailure(error, 'Failed to create local account');
    }
  }

  async replacePassword(
    userId: string,
    passwordHash: string,
    tx?: TransactionScope,
  ): Promise<void> {
    const orm = this.ormOf(tx);
    try {
      await orm.Account.upsert({
        conflictOn: ['providerId', 'accountId'],
        update: { password: passwordHash },
        create: {
          userId,
          issuer: LOCAL_CREDENTIAL_ISSUER,
          providerId: CREDENTIAL_PROVIDER_ID,
          accountId: userId,
          password: passwordHash,
        },
      });
    } catch (error) {
      throw infraFailure(error, 'Failed to store credential account');
    }
  }

  async hasPassword(userId: string, tx?: TransactionScope): Promise<boolean> {
    const orm = this.ormOf(tx);
    try {
      const account = await orm.Account.where({
        userId,
        providerId: CREDENTIAL_PROVIDER_ID,
      })
        .select('password')
        .first();
      return account?.password !== null && account?.password !== undefined;
    } catch (error) {
      throw infraFailure(error, 'Failed to check credential account');
    }
  }

  async softDeleteUser(userId: string, deletedAt: Date): Promise<void> {
    try {
      const row = await this.prisma.orm.User.where({ id: userId }).updateFirst({
        deletedAt,
        status: UserStatus.deleted,
      });
      if (row == null) {
        throw missingUser();
      }
    } catch (error) {
      throw infraFailure(error, 'Failed to soft-delete user');
    }
  }

  async markEmailVerified(userId: string, at: Date): Promise<void> {
    try {
      const row = await this.prisma.orm.User.where({ id: userId }).updateFirst({
        isEmailVerified: true,
        emailVerifiedAt: at,
      });
      if (row == null) {
        throw missingUser();
      }
    } catch (error) {
      throw infraFailure(error, 'Failed to mark email verified');
    }
  }

  private async loadCredentialAccount(
    where: { email: string } | { id: string },
  ): Promise<LocalCredentialAccount | null> {
    const record = await this.prisma.orm.User.where(where)
      .select('id', 'email', 'status')
      .include('accounts', (accounts) =>
        accounts
          .where({ providerId: CREDENTIAL_PROVIDER_ID })
          .select('password')
          .limit(1),
      )
      .first();
    if (record === null) return null;

    return {
      userId: record.id,
      email: record.email,
      status: record.status,
      password: toStoredPassword(record.accounts[0]?.password),
    };
  }

  private ormOf(tx: TransactionScope | undefined): AuthOrm {
    return tx === undefined
      ? this.prisma.orm
      : (tx as Pick<LucentDb, 'orm'>).orm.public;
  }
}

function missingUser(): Error & { code: 'ORM.MUTATION_ROW_MISSING' } {
  return Object.assign(new Error('User row is missing'), {
    code: 'ORM.MUTATION_ROW_MISSING' as const,
  });
}

/**
 * 把 Prisma 故障折成**真实的 Error** 抛出。
 *
 * 端口返回 Promise 而不是 Result：失败要在应用层被 `fromPromise` 与
 * `mapUnknownToDependencyFailure` 统一抬进 Result 通道，因此这里抛
 * `DomainFailureException`（`only-throw-error` 要求 Error 实例），由上层
 * mapper 还原成 `DEPENDENCY_UNAVAILABLE`——绝不折叠成「密码错」。
 */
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
