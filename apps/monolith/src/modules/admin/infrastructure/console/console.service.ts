import { Prisma, UserStatus } from '#generated/prisma/client.js';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RuntimeConfigService } from '../../../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../../../config/runtime/runtime-config.types.js';
import { PrismaService } from '../../../../prisma/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import type { AuditLogListQuery } from '../../../audit-log/index.js';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import type { AdminAuditLogListQueryDto } from '../../application/ports/admin-audit-logs.js';
import type { AdminUserListQueryDto } from '../../application/ports/admin-users.js';

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const NEW_USER_WINDOW_DAYS = 30;
const PRODUCT_EVENT_WINDOW_HOURS = 24;

@Injectable()
export class AdminConsoleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
    private readonly configService: ConfigService,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {}

  async getOverview() {
    const now = new Date();
    const newUserSince = new Date(
      now.getTime() - NEW_USER_WINDOW_DAYS * MS_PER_DAY,
    );
    const productEventLogSince = new Date(
      now.getTime() - PRODUCT_EVENT_WINDOW_HOURS * MS_PER_HOUR,
    );

    const [active, suspended, newLast30Days, productEventLogLast24Hours] =
      await Promise.all([
        this.prisma.nonDeleted.user.count({
          where: { status: UserStatus.active },
        }),
        this.prisma.nonDeleted.user.count({
          where: { status: UserStatus.suspended },
        }),
        this.prisma.nonDeleted.user.count({
          where: {
            status: { not: UserStatus.deleted },
            createdAt: { gte: newUserSince },
          },
        }),
        this.prisma.userProductEventLog.count({
          where: { occurredAt: { gte: productEventLogSince } },
        }),
      ]);

    return {
      generatedAt: now.toISOString(),
      users: { total: active + suspended, active, suspended, newLast30Days },
      productEventLogLast24Hours,
    };
  }

  /**
   * Enablement of the optional assistant sidecars, read from the same snapshot
   * their clients use, with the environment as the fallback. Flags only —
   * deliberately no base URLs or keys. Read per call so the console never
   * reports a flag that a push has already changed.
   */
  getDependencies() {
    const values = this.runtimeConfig?.getSnapshot().values;
    return {
      lightrag: {
        enabled:
          values?.[EnvKey.LIGHTRAG_ENABLED] ??
          this.configService.get<string>(EnvKey.LIGHTRAG_ENABLED) === 'true',
      },
      semantica: {
        enabled:
          values?.[EnvKey.SEMANTICA_ENABLED] ??
          this.configService.get<string>(EnvKey.SEMANTICA_ENABLED) === 'true',
      },
      generatedAt: new Date().toISOString(),
    };
  }

  async listUsers(query: AdminUserListQueryDto) {
    const where: Prisma.UserWhereInput = {
      status: query.status ?? { not: UserStatus.deleted },
      ...(query.q === undefined
        ? {}
        : {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' } },
              { nickname: { contains: query.q, mode: 'insensitive' } },
            ],
          }),
    };
    const [users, total] = await Promise.all([
      this.prisma.nonDeleted.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          nickname: true,
          status: true,
          isEmailVerified: true,
          createdAt: true,
          lastLoginAt: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.nonDeleted.user.count({ where }),
    ]);

    const adminGrants =
      users.length === 0
        ? []
        : await this.prisma.adminUser.findMany({
            where: { userId: { in: users.map((user) => user.id) } },
            select: { userId: true, role: true },
          });
    const rolesByUserId = new Map(
      adminGrants.map((grant) => [grant.userId, grant.role]),
    );

    return {
      items: users.map((user) => ({
        id: user.id,
        email: user.email,
        nickname: user.nickname,
        status: user.status,
        isEmailVerified: user.isEmailVerified,
        createdAt: user.createdAt.toISOString(),
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
        adminRole: rolesByUserId.get(user.id) ?? null,
      })),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async getUser(id: string) {
    const user = await this.prisma.nonDeleted.user.findFirst({
      where: { id, status: { not: UserStatus.deleted } },
      select: {
        id: true,
        email: true,
        nickname: true,
        status: true,
        isEmailVerified: true,
        createdAt: true,
        lastLoginAt: true,
      },
    });
    if (user === null) {
      return null;
    }
    const adminGrant = await this.prisma.adminUser.findUnique({
      where: { userId: id },
      select: { role: true },
    });

    return {
      id: user.id,
      email: user.email,
      nickname: user.nickname,
      status: user.status,
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      adminRole: adminGrant?.role ?? null,
    };
  }

  async listAuditLogs(query: AdminAuditLogListQueryDto) {
    const auditQuery: AuditLogListQuery = {
      page: query.page,
      limit: query.limit,
      ...(query.actorUserId === undefined ? {} : { userId: query.actorUserId }),
      ...(query.action === undefined ? {} : { action: query.action }),
      ...(query.resourceType === undefined
        ? {}
        : { resourceType: query.resourceType }),
    };
    const result = await this.auditLogService.listEntries(auditQuery);
    const actorIds = [
      ...new Set(result.items.map((entry) => entry.userId).filter(Boolean)),
    ];
    const actors =
      actorIds.length === 0
        ? []
        : await this.prisma.user.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, email: true },
          });
    const emailById = new Map(actors.map((actor) => [actor.id, actor.email]));
    return {
      ...result,
      items: result.items.map(({ userId, ...entry }) => ({
        ...entry,
        actorUserId: userId,
        actorEmail: emailById.get(userId) ?? null,
      })),
    };
  }
}
