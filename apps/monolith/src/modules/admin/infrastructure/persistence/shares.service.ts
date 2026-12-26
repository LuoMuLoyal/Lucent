import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/index.js';
import { now } from '../../../../common/index.js';
import { unwrapResult } from '../../../../common/result/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import type {
  AdminShareListQueryDto,
  AdminShareListResponseDto,
} from '../../adapters/http/dto/ops.js';

/**
 * Admin revoke of another user's clinic-summary share link.
 *
 * The write is issued directly against `user_clinic_summary_share` rather than
 * routed through the `clinic` module's `ShareService`: `clinic` reaches
 * `product`, which imports `AdminModule` (for `AdminGuard`), so an
 * `AdminModule → ClinicModule` import would form a module cycle. The domain
 * consequence is deliberate — an administrative revoke must not emit the
 * user-facing `visit_summary_share_revoked` telemetry event, which is why only
 * the `revokedAt` mutation (plus an audit entry) is performed here.
 */
@Injectable()
export class AdminSharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(query: AdminShareListQueryDto): Promise<AdminShareListResponseDto> {
    const current = now();
    let shares = this.prisma.orm.UserClinicSummaryShare;
    if (query.userId !== undefined) {
      shares = shares.where({ userId: query.userId });
    }
    if (query.status === 'revoked') {
      shares = shares.where((share) => share.revokedAt.isNotNull());
    } else if (query.status === 'expired') {
      shares = shares
        .where({ revokedAt: null })
        .where((share) => share.expiresAt.lt(current));
    } else if (query.status === 'active') {
      shares = shares
        .where({ revokedAt: null })
        .where((share) => share.expiresAt.gte(current));
    }

    const [rows, counted] = await Promise.all([
      shares
        .include('user', (user) => user.select('email'))
        .orderBy((share) => share.createdAt.desc())
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      shares.aggregate((agg) => ({ n: agg.count() })),
    ]);

    return {
      items: rows.map((row) => {
        const status =
          row.revokedAt != null
            ? ('revoked' as const)
            : row.expiresAt < current
              ? ('expired' as const)
              : ('active' as const);
        return {
          id: row.id,
          userId: row.userId,
          userEmail: row.user?.email ?? null,
          eventId: row.eventId,
          expiresAt: row.expiresAt.toISOString(),
          revokedAt: row.revokedAt?.toISOString() ?? null,
          accessCount: row.accessCount,
          createdAt: row.createdAt.toISOString(),
          status,
        };
      }),
      total: counted.n,
      page: query.page,
      limit: query.limit,
    };
  }

  /**
   * Revokes a share owned by `userId`. Returns `false` only when the share does
   * not exist or belongs to a different user; re-revoking an already-revoked
   * share is an idempotent success.
   */
  async revoke(
    actorUserId: string,
    userId: string,
    shareId: string,
  ): Promise<boolean> {
    const share = await this.prisma.orm.UserClinicSummaryShare.where({
      id: shareId,
      userId,
    })
      .select('id', 'revokedAt')
      .first();
    if (share === null) return false;

    if (share.revokedAt !== null) return true;

    await this.prisma.orm.UserClinicSummaryShare.where({
      id: shareId,
    }).updateAndCount({ revokedAt: now() });
    await unwrapResult(
      this.auditLog.log({
        userId: actorUserId,
        action: 'admin.users.shares.revoke',
        resourceType: 'user_clinic_summary_share',
        resourceId: shareId,
        metadata: { targetUserId: userId },
      }),
    );
    return true;
  }
}
