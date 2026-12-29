import { or } from '@prisma/orm-postgres/orm-client';
import { UserStatus } from '../../../../common/contracts/prisma.js';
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
        this.prisma.orm.User.where({
          deletedAt: null,
          status: UserStatus.active,
        }).aggregate((agg) => ({ n: agg.count() })),
        this.prisma.orm.User.where({
          deletedAt: null,
          status: UserStatus.suspended,
        }).aggregate((agg) => ({ n: agg.count() })),
        this.prisma.orm.User.where({ deletedAt: null })
          .where((user) => user.status.neq(UserStatus.deleted))
          .where((user) => user.createdAt.gte(newUserSince))
          .aggregate((agg) => ({ n: agg.count() })),
        this.prisma.orm.UserProductEventLog.where((row) =>
          row.occurredAt.gte(productEventLogSince),
        ).aggregate((agg) => ({ n: agg.count() })),
      ]);
    const activeCount = active.n;
    const suspendedCount = suspended.n;
    const newLast30DaysCount = newLast30Days.n;
    const productEventCount = productEventLogLast24Hours.n;

    return {
      generatedAt: now.toISOString(),
      users: {
        total: activeCount + suspendedCount,
        active: activeCount,
        suspended: suspendedCount,
        newLast30Days: newLast30DaysCount,
      },
      productEventLogLast24Hours: productEventCount,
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
    let filtered = this.prisma.orm.User.where({ deletedAt: null });
    if (query.status === undefined) {
      filtered = filtered.where((user) => user.status.neq(UserStatus.deleted));
    } else {
      filtered = filtered.where({ status: query.status });
    }
    if (query.q !== undefined) {
      const pattern = `%${query.q}%`;
      filtered = filtered.where((user) =>
        or(user.email.ilike(pattern), user.nickname.ilike(pattern)),
      );
    }
    const [users, counted] = await Promise.all([
      filtered
        .select(
          'id',
          'email',
          'nickname',
          'status',
          'isEmailVerified',
          'createdAt',
          'lastLoginAt',
        )
        .orderBy([(user) => user.createdAt.desc(), (user) => user.id.desc()])
        .offset((query.page - 1) * query.limit)
        .limit(query.limit)
        .all(),
      filtered.aggregate((agg) => ({ n: agg.count() })),
    ]);

    const adminGrants =
      users.length === 0
        ? []
        : await this.prisma.orm.AdminUser.where((grant) =>
            grant.userId.in(users.map((user) => user.id)),
          )
            .select('userId', 'role')
            .all();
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
      total: counted.n,
      page: query.page,
      limit: query.limit,
    };
  }

  async getUser(id: string) {
    const user = await this.prisma.orm.User.where({
      id,
      deletedAt: null,
    })
      .where((row) => row.status.neq(UserStatus.deleted))
      .select(
        'id',
        'email',
        'nickname',
        'status',
        'isEmailVerified',
        'createdAt',
        'lastLoginAt',
      )
      .first();
    if (user === null) {
      return null;
    }
    const adminGrant = await this.prisma.orm.AdminUser.where({
      userId: id,
    })
      .select('role')
      .first();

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
        : await this.prisma.orm.User.where((user) => user.id.in(actorIds))
            .select('id', 'email')
            .all();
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
