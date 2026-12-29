/**
 * Repository abstraction for user account data access during auth flows.
 *
 * Decouples AuthAccountService from direct PrismaService usage.
 */
import { Injectable } from '@nestjs/common';
import { UserStatus } from '../../../common/contracts/prisma.js';
import { fromPrismaResult } from '../../../common/index.js';
import { PrismaService } from '../../../prisma/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../common/result/index.js';

export abstract class AuthAccountRepositoryPort {
  abstract softDeleteUser(
    userId: string,
    deletedAt: Date,
  ): ResultAsync<void, DomainFailure>;
}

@Injectable()
export class AuthAccountRepository implements AuthAccountRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  softDeleteUser(
    userId: string,
    deletedAt: Date,
  ): ResultAsync<void, DomainFailure> {
    return fromPrismaResult(this.writeSoftDelete(userId, deletedAt));
  }

  private async writeSoftDelete(
    userId: string,
    deletedAt: Date,
  ): Promise<void> {
    const row = await this.prisma.orm.User.where({ id: userId }).updateFirst({
      deletedAt,
      status: UserStatus.deleted,
    });
    if (row == null) {
      throw Object.assign(new Error('User row is missing'), {
        code: 'ORM.MUTATION_ROW_MISSING' as const,
      });
    }
  }
}
