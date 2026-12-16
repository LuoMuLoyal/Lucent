import { Prisma, UserStatus } from '#generated/prisma/client.js';
import {
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HealthCheckService,
  type HealthCheckResult,
  type HealthIndicatorFunction,
} from '@nestjs/terminus';
import { RuntimeConfigService } from '../../../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../../../config/runtime/runtime-config.types.js';
import {
  AppInfoHealthIndicator,
  CacheHealthIndicator,
  DatabaseHealthIndicator,
} from '../../../../common/index.js';
import {
  buildPostgresExtensionsStatus,
  PostgresExtensionProbeService,
  PrismaService,
} from '../../../../prisma/index.js';
import { AuditLogService } from '../../../audit-log/index.js';
import type { AuditLogListQuery } from '../../../audit-log/index.js';
import { resolveCapabilityDeclarations } from '../../../../config/capabilities/catalog.js';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import type { AdminAuditLogListQueryDto } from '../../application/ports/admin-audit-logs.js';
import type { AdminUserListQueryDto } from '../../application/ports/admin-users.js';
import type { AdminDependenciesResponseDto } from '../../adapters/http/dto/dependencies.js';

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
    private readonly healthCheckService: HealthCheckService,
    private readonly appInfo: AppInfoHealthIndicator,
    private readonly database: DatabaseHealthIndicator,
    private readonly cache: CacheHealthIndicator,
    private readonly postgresExtensions: PostgresExtensionProbeService,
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
   * Sidecar enablement plus a deep health snapshot for the admin operations
   * page. Flags and indicator names only — no base URLs or keys. Sidecar
   * flags are read per call from the runtime snapshot (env fallback) so a
   * published override is visible without restart.
   */
  async getDependencies(): Promise<AdminDependenciesResponseDto> {
    const values = this.runtimeConfig?.getSnapshot().values;
    const [health, extensionProbe] = await Promise.all([
      this.runDeepHealth(),
      this.postgresExtensions.probe({ force: true }),
    ]);
    const envOverlay: Partial<Record<string, string | boolean | undefined>> = {};
    for (const key of Object.values(EnvKey)) {
      const value = this.configService.get<string | number | boolean>(key);
      if (value === undefined) continue;
      envOverlay[key] = typeof value === 'number' ? String(value) : value;
    }
    if (values !== undefined) {
      for (const [key, value] of Object.entries(values)) {
        envOverlay[key] =
          typeof value === 'number' ? String(value) : (value as string | boolean);
      }
    }
    const capabilities = resolveCapabilityDeclarations(envOverlay);
    const byId = new Map(capabilities.map((slot) => [slot.id, slot]));
    const vectorProvider =
      (typeof envOverlay[EnvKey.VECTOR_PROVIDER] === 'string'
        ? envOverlay[EnvKey.VECTOR_PROVIDER]
        : this.configService.get<string>(EnvKey.VECTOR_PROVIDER)) ?? 'pgvector';
    return {
      lightrag: this.sidecarFromDeclaration(
        byId.get('lightrag'),
        this.flagEnabled(EnvKey.LIGHTRAG_ENABLED, values),
      ),
      semantica: this.sidecarFromDeclaration(
        byId.get('semantica'),
        this.flagEnabled(EnvKey.SEMANTICA_ENABLED, values),
      ),
      mem0: this.sidecarFromDeclaration(
        byId.get('mem0'),
        this.flagEnabled(EnvKey.MEM0_ENABLED, values),
      ),
      postgresExtensions: buildPostgresExtensionsStatus(
        extensionProbe,
        vectorProvider,
      ),
      capabilities,
      health: {
        status: health.status,
        details: Object.fromEntries(
          Object.entries(health.details).map(([name, indicator]) => [
            name,
            {
              status: indicator.status,
              ...(typeof indicator['message'] === 'string'
                ? { message: indicator['message'] }
                : {}),
              ...(typeof indicator['durationMs'] === 'number'
                ? { durationMs: indicator['durationMs'] }
                : {}),
            },
          ]),
        ),
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private sidecarFromDeclaration(
    declaration:
      | {
          status: AdminDependenciesResponseDto['lightrag']['status'];
          operatorMessage: string;
          userMessage: string | null;
          enableHint: string | null;
        }
      | undefined,
    enabled: boolean,
  ): AdminDependenciesResponseDto['lightrag'] {
    if (declaration !== undefined) {
      return {
        enabled,
        status: declaration.status,
        operatorMessage: declaration.operatorMessage,
        userMessage: declaration.userMessage,
        enableHint: declaration.enableHint,
      };
    }
    return {
      enabled,
      status: enabled ? 'active' : 'inactive',
      operatorMessage: enabled
        ? 'Sidecar is enabled.'
        : 'Sidecar is disabled for this process.',
      userMessage: enabled
        ? null
        : 'This capability is not enabled on this deployment.',
      enableHint: enabled
        ? null
        : 'Enable the matching *_ENABLED env flag and restart.',
    };
  }

  private flagEnabled(
    key: EnvKey,
    values: Record<string, unknown> | undefined,
  ): boolean {
    const published = values?.[key];
    if (typeof published === 'boolean') return published;
    if (typeof published === 'string') return published === 'true';
    return this.configService.get<string>(key) === 'true';
  }

  private async runDeepHealth(): Promise<HealthCheckResult> {
    const indicators: HealthIndicatorFunction[] = [
      () => this.appInfo.info(),
      () => this.database.ping({ verbose: true }),
      () => this.cache.ping({ verbose: true }),
    ];
    try {
      return await this.healthCheckService.check(indicators);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        return error.getResponse() as HealthCheckResult;
      }
      throw error;
    }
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
      ...(query.from === undefined ? {} : { createdFrom: new Date(query.from) }),
      ...(query.to === undefined ? {} : { createdTo: new Date(query.to) }),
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
