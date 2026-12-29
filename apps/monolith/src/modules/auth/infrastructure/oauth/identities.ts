import { randomUUID } from 'node:crypto';
import { normalizeEmail, fromPrismaResult } from '../../../../common/index.js';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  mapUnknownToDependencyFailure,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { Injectable } from '@nestjs/common';

import { PrismaService, toJsonValue } from '../../../../prisma/index.js';
import { UserStatus, type User } from '../../../../common/contracts/prisma.js';
import type { OidcProviderProfile } from '../../application/ports/oidc-provider.js';
import { toOAuthIdentity } from './profile-mapping.js';
import {
  decideOAuthAccount,
  normalizedIdentityEmail,
  type OAuthAccountFacts,
  type OAuthIdentity,
} from '../../domain/account/oauth-identity.js';

/**
 * OIDC 身份 → 账号归属的持久化与执行。
 *
 * 判定规则在 `domain/account/oauth-identity.ts`：已有 `(provider, sub)` 身份
 * 登录原用户；邮箱被占用返回 `AUTH_EMAIL_IN_USE`；否则新建用户与身份行。
 * 不按邮箱自动合并，也不迁移旧社交厂商身份。
 */
@Injectable()
export class AuthOAuthService {
  constructor(private readonly prisma: PrismaService) {}

  findOrCreateOAuthUser(
    profile: OidcProviderProfile,
  ): ResultAsync<User, DomainFailure> {
    const identity = toOAuthIdentity(profile);

    return this.loadAccountFacts(identity).andThen((facts) => {
      const decision = decideOAuthAccount(identity, facts);

      switch (decision.kind) {
        case 'link-existing':
          return this.requireUser(decision.userId);
        case 'email-in-use':
          return errAsync(
            createDomainFailure({
              kind: 'conflict',
              code: 'AUTH_EMAIL_IN_USE',
            }),
          );
        case 'create-new':
          return this.createOAuthUser(profile);
      }
    });
  }

  updateOAuthLoginUser(
    user: User,
    profile: OidcProviderProfile,
  ): ResultAsync<User, DomainFailure> {
    return fromPrismaResult(this.writeOAuthLoginUser(user.id, profile));
  }

  // ── 事实查询 ─────────────────────────────────────────────────

  private loadAccountFacts(
    identity: OAuthIdentity,
  ): ResultAsync<OAuthAccountFacts, DomainFailure> {
    const email = normalizedIdentityEmail(identity);

    return this.findAccountUser(
      identity.provider,
      identity.providerUserId,
    ).andThen((linked) =>
      this.findUserByEmail(email).map((byEmail) => ({
        linkedUserId: linked?.id ?? null,
        emailUserId: byEmail?.id ?? null,
      })),
    );
  }

  private findAccountUser(
    providerId: string,
    accountId: string,
  ): ResultAsync<User | null, DomainFailure> {
    return fromPromise(
      this.prisma.orm.Account.where({ providerId, accountId })
        .where((account) => account.user.some({ deletedAt: null }))
        .include('user')
        .first()
        .then((account) => account?.user ?? null),
      (error) =>
        mapUnknownToDependencyFailure(error, 'Failed to load OAuth account'),
    );
  }

  private findUserByEmail(
    email: string | null,
  ): ResultAsync<User | null, DomainFailure> {
    if (email === null) return okAsync(null);

    return fromPromise(this.prisma.orm.User.where({ email }).first(), (error) =>
      mapUnknownToDependencyFailure(error, 'Failed to load user by email'),
    );
  }

  private requireUser(userId: string): ResultAsync<User, DomainFailure> {
    return fromPromise(
      this.prisma.orm.User.where({ id: userId, deletedAt: null }).first(),
      (error) =>
        mapUnknownToDependencyFailure(error, 'Failed to load OAuth user'),
    ).andThen((user) =>
      user === null
        ? errAsync(
            createDomainFailure({
              kind: 'dependency',
              code: 'DEPENDENCY_UNAVAILABLE',
              detail: 'OAuth account owner disappeared between queries',
            }),
          )
        : okAsync(user),
    );
  }

  // ── 写入 ─────────────────────────────────────────────────────

  private createOAuthUser(
    profile: OidcProviderProfile,
  ): ResultAsync<User, DomainFailure> {
    return fromPrismaResult(
      this.prisma.db.transaction(async (tx) => {
        const user = await tx.orm.public.User.create({
          ...(profile.email != null
            ? { email: normalizeEmail(profile.email) }
            : {}),
          ...(profile.nickname !== undefined
            ? { nickname: profile.nickname }
            : {}),
          ...(profile.avatar !== undefined ? { avatar: profile.avatar } : {}),
          ...(profile.emailVerifiedAt !== undefined
            ? { emailVerifiedAt: profile.emailVerifiedAt }
            : {}),
        });
        await tx.orm.public.UserProfile.create({ userId: user.id });
        await tx.orm.public.Account.create(
          this.toAccountCreateData(user.id, profile),
        );
        return user;
      }),
    );
  }

  private async writeOAuthLoginUser(
    userId: string,
    profile: OidcProviderProfile,
  ): Promise<User> {
    const row = await this.prisma.orm.User.where({ id: userId }).updateFirst({
      lastLoginAt: new Date(),
      status: UserStatus.active,
      ...(profile.nickname !== undefined ? { nickname: profile.nickname } : {}),
      ...(profile.avatar !== undefined ? { avatar: profile.avatar } : {}),
    });
    if (row == null) {
      throw Object.assign(new Error('User row is missing'), {
        code: 'ORM.MUTATION_ROW_MISSING' as const,
      });
    }
    return row;
  }

  private toAccountCreateData(userId: string, profile: OidcProviderProfile) {
    const email = profile.email;
    return {
      id: randomUUID(),
      userId,
      issuer: profile.provider,
      providerId: profile.provider,
      accountId: profile.providerUserId,
      ...(email !== undefined
        ? { providerEmail: email === null ? null : normalizeEmail(email) }
        : {}),
      ...(profile.emailVerifiedAt !== undefined
        ? { providerEmailVerifiedAt: profile.emailVerifiedAt }
        : {}),
      ...(profile.rawProfile !== undefined
        ? { rawProfile: toJsonValue(profile.rawProfile) }
        : {}),
    };
  }
}
