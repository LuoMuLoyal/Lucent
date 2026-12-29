import { Injectable } from '@nestjs/common';
import {
  AdminRole,
  UserStatus,
  type AdminUser,
  type User,
} from '../../../../common/contracts/prisma.js';
import { PrismaService } from '../../../../prisma/index.js';
import {
  createDomainFailure,
  DomainFailureException,
  unwrapResult,
} from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import type { AdminAdminSummaryDto } from '../../application/ports/admin-admins.js';

export type AdminRoleSetOutcome =
  | { status: 'ok'; admin: AdminAdminSummaryDto }
  | { status: 'self' }
  | { status: 'user_not_found' }
  | { status: 'last_super_admin' };

export type AdminRemoveOutcome =
  | 'ok'
  | 'not_found'
  | 'self'
  | 'last_super_admin';

type AdminGrantRow = Pick<
  AdminUser,
  'userId' | 'role' | 'createdAt' | 'updatedAt'
> & {
  user: Pick<User, 'email' | 'nickname' | 'status'> | null;
};

/**
 * @throws {DomainFailureException} when the grantee has no email — an admin
 *   account without a deliverable address cannot be audited or recovered, so
 *   granting a role to one is rejected rather than rendering a null in the
 *   console. (OAuth-only users can have `email: null` since the column became
 *   nullable.)
 */
function toSummary(row: AdminGrantRow): AdminAdminSummaryDto {
  if (row.user == null || row.user.email === null) {
    throw new DomainFailureException(
      createDomainFailure({
        kind: 'conflict',
        code: 'RESOURCE_CONFLICT',
        detail:
          'Cannot grant an admin role to an account without an email address',
      }),
    );
  }

  return {
    userId: row.userId,
    email: row.user.email,
    nickname: row.user.nickname,
    userStatus: row.user.status,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const GRANT_SELECT = ['userId', 'role', 'createdAt', 'updatedAt'] as const;

/**
 * Owner of the `admin_users` table — the admin console writes RBAC grants here.
 * Enforces the two invariants that keep the console from locking itself out:
 * an actor can never change or remove its own role, and the last remaining
 * SUPER_ADMIN can never be demoted or removed.
 */
@Injectable()
export class AdminAdminsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  private grants() {
    return this.prisma.orm.AdminUser.select(...GRANT_SELECT).include(
      'user',
      (user) => user.select('email', 'nickname', 'status'),
    );
  }

  async list(): Promise<{ items: AdminAdminSummaryDto[]; total: number }> {
    const rows = await this.grants()
      .orderBy([(row) => row.createdAt.asc(), (row) => row.userId.asc()])
      .all();
    return { items: rows.map(toSummary), total: rows.length };
  }

  async getRole(userId: string): Promise<AdminRole | null> {
    const grant = await this.prisma.orm.AdminUser.where({ userId })
      .select('role')
      .first();
    return grant?.role ?? null;
  }

  async isSuperAdmin(userId: string): Promise<boolean> {
    return (await this.getRole(userId)) === AdminRole.SUPER_ADMIN;
  }

  async getOne(userId: string): Promise<AdminAdminSummaryDto | null> {
    const row = await this.grants().where({ userId }).first();
    return row === null ? null : toSummary(row);
  }

  /** Creates or replaces the grant for `targetUserId`. */
  async setRole(
    actorUserId: string,
    targetUserId: string,
    role: AdminRole,
  ): Promise<AdminRoleSetOutcome> {
    if (actorUserId === targetUserId) return { status: 'self' };

    const target = await this.prisma.orm.User.where({ id: targetUserId })
      .where((user) => user.status.neq(UserStatus.deleted))
      .select('id')
      .first();
    if (target === null) return { status: 'user_not_found' };

    const existing = await this.prisma.orm.AdminUser.where({
      userId: targetUserId,
    })
      .select('role')
      .first();

    if (existing?.role === AdminRole.SUPER_ADMIN && role !== AdminRole.SUPER_ADMIN) {
      if (await this.isLastSuperAdmin(targetUserId)) {
        return { status: 'last_super_admin' };
      }
    }

    await this.prisma.orm.AdminUser.upsert({
      conflictOn: ['userId'],
      create: { userId: targetUserId, role },
      update: { role },
    });
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.admins.role.set',
        resourceType: 'admin_user',
        resourceId: targetUserId,
        metadata: { before: existing?.role ?? null, after: role },
      }),
    );

    const admin = await this.getOne(targetUserId);
    if (admin === null) return { status: 'user_not_found' };
    return { status: 'ok', admin };
  }

  /** Removes the grant for `targetUserId`. */
  async remove(
    actorUserId: string,
    targetUserId: string,
  ): Promise<AdminRemoveOutcome> {
    if (actorUserId === targetUserId) return 'self';

    const existing = await this.prisma.orm.AdminUser.where({
      userId: targetUserId,
    })
      .select('role')
      .first();
    if (existing === null) return 'not_found';

    if (
      existing.role === AdminRole.SUPER_ADMIN &&
      (await this.isLastSuperAdmin(targetUserId))
    ) {
      return 'last_super_admin';
    }

    await this.prisma.orm.AdminUser.where({
      userId: targetUserId,
    }).deleteAndCount();
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.admins.remove',
        resourceType: 'admin_user',
        resourceId: targetUserId,
        metadata: { before: existing.role, after: null },
      }),
    );
    return 'ok';
  }

  private async isLastSuperAdmin(userId: string): Promise<boolean> {
    const others = await this.prisma.orm.AdminUser.where((admin) =>
      admin.userId.neq(userId),
    )
      .where({ role: AdminRole.SUPER_ADMIN })
      .aggregate((agg) => ({ n: agg.count() }));
    return others.n === 0;
  }
}
