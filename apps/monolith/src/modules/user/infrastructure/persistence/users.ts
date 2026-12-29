/**
 * Prisma implementation of `UserRepositoryPort`
 * (`application/ports/users.ts`).
 *
 * This is the module's only Prisma touchpoint. Reads hide soft-deleted rows
 * with `deletedAt: null`. Unique conflicts map to `RESOURCE_CONFLICT`.
 * Soft delete writes `status` and `deletedAt` together.
 */

import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import { UserStatus, type User } from '../../../../common/contracts/prisma.js';
import { fromPrismaResult } from '../../../../common/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import type {
  UserCreateInput,
  UserRepositoryPort,
  UserStatusSnapshot,
  UserUpdateInput,
} from '../../application/ports/users.js';

@Injectable()
export class PrismaUsers implements UserRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<User | null> {
    return this.prisma.orm.User.where({ id, deletedAt: null }).first();
  }

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.orm.User.where({ email, deletedAt: null }).first();
  }

  create(data: UserCreateInput): ResultAsync<User, DomainFailure> {
    return fromPrismaResult(
      this.prisma.db.transaction(async (tx) => {
        const user = await tx.orm.public.User.create({
          ...(data.email !== undefined ? { email: data.email } : {}),
          ...(data.nickname !== undefined ? { nickname: data.nickname } : {}),
          ...(data.avatar !== undefined ? { avatar: data.avatar } : {}),
          ...(data.isEmailVerified !== undefined
            ? { isEmailVerified: data.isEmailVerified }
            : {}),
          ...(data.status !== undefined ? { status: data.status } : {}),
          ...(data.emailVerifiedAt !== undefined
            ? { emailVerifiedAt: data.emailVerifiedAt }
            : {}),
          ...(data.lastLoginAt !== undefined
            ? { lastLoginAt: data.lastLoginAt }
            : {}),
        });
        await tx.orm.public.UserProfile.create({
          userId: user.id,
          ...(data.profile?.locale !== undefined
            ? { locale: data.profile.locale }
            : {}),
        });
        return user;
      }),
    );
  }

  update(id: string, data: UserUpdateInput): ResultAsync<User, DomainFailure> {
    return fromPrismaResult(this.writeUser(id, data));
  }

  async updateByEmail(
    email: string,
    data: UserUpdateInput,
  ): Promise<User | null> {
    const user = await this.findByEmail(email);
    if (!user) {
      return null;
    }
    return this.writeUser(user.id, data);
  }

  async findStatus(userId: string): Promise<UserStatusSnapshot | null> {
    return this.prisma.orm.User.where({ id: userId })
      .where((user) => user.status.neq(UserStatus.deleted))
      .select('status')
      .first();
  }

  async setStatus(
    userId: string,
    status: UserStatus,
  ): Promise<UserStatusSnapshot> {
    const row = await this.prisma.orm.User.where({ id: userId })
      .select('status')
      .updateFirst({ status });
    if (row == null) {
      throw missingRow();
    }
    return row;
  }

  async softDelete(userId: string, at: Date): Promise<void> {
    const row = await this.prisma.orm.User.where({ id: userId }).updateFirst({
      status: UserStatus.deleted,
      deletedAt: at,
    });
    if (row == null) {
      throw missingRow();
    }
  }

  private async writeUser(id: string, data: UserUpdateInput): Promise<User> {
    if (isEmptyUpdate(data)) {
      const row = await this.prisma.orm.User.where({ id }).first();
      if (row == null) throw missingRow();
      return row;
    }
    const row = await this.prisma.orm.User.where({ id }).updateFirst({
      ...(data.email !== undefined ? { email: data.email } : {}),
      ...(data.nickname !== undefined ? { nickname: data.nickname } : {}),
      ...(data.avatar !== undefined ? { avatar: data.avatar } : {}),
      ...(data.isEmailVerified !== undefined
        ? { isEmailVerified: data.isEmailVerified }
        : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.emailVerifiedAt !== undefined
        ? { emailVerifiedAt: data.emailVerifiedAt }
        : {}),
      ...(data.lastLoginAt !== undefined
        ? { lastLoginAt: data.lastLoginAt }
        : {}),
      ...(data.deletedAt !== undefined ? { deletedAt: data.deletedAt } : {}),
    });
    if (row == null) throw missingRow();
    return row;
  }
}

function isEmptyUpdate(data: UserUpdateInput): boolean {
  return (
    data.email === undefined &&
    data.nickname === undefined &&
    data.avatar === undefined &&
    data.isEmailVerified === undefined &&
    data.status === undefined &&
    data.emailVerifiedAt === undefined &&
    data.lastLoginAt === undefined &&
    data.deletedAt === undefined
  );
}

function missingRow(): Error & { code: 'ORM.MUTATION_ROW_MISSING' } {
  return Object.assign(new Error('User row is missing'), {
    code: 'ORM.MUTATION_ROW_MISSING' as const,
  });
}
