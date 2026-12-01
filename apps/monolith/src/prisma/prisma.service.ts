import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '#generated/prisma/client.js';
import {
  DEFAULT_DATABASE_CONNECT_TIMEOUT_MS,
  DEFAULT_DATABASE_POOL_IDLE_TIMEOUT_MS,
  DEFAULT_DATABASE_POOL_MAX,
  DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
} from '../config/app-defaults.constants.js';
import { EnvKey } from '../config/env/env-keys.enum.js';
import { RuntimeConfigService } from '../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../config/runtime/runtime-config.types.js';
import { getActiveTraceId } from '../common/logger/trace-context.utils.js';
import { MetricsService } from '../common/metrics/metrics.service.js';
import { prismaQueryLabels } from './query-labels.js';
import {
  applySoftDeleteExtension,
  type ExtendedPrismaClient,
} from './prisma.extension.js';

/**
 * NestJS wrapper around the Prisma client with two architecture-level
 * enhancements (2026-07-17 architecture review, item 3):
 *
 * 1. **Soft-delete query variants** — the internal `_extended` client is
 *    created via `$extends` and exposes `nonDeleted` namespaces on the four
 *    models that carry a `deletedAt` column (User, userRecord,
 *    UserReminder, UserDoseLog).  Use
 *    `prisma.nonDeleted.user.findMany(...)` to automatically filter out
 *    soft-deleted rows without manually spreading `deletedAt: null`.
 *
 * 2. **Slow-query observability** — the `query` log level is emitted as an
 *    event; the `$on('query')` handler logs queries whose duration exceeds
 *    `SLOW_QUERY_THRESHOLD_MS` (default 500 ms) to Winston, including the
 *    SQL text (parameterised placeholders only — actual parameter values
 *    are never logged) and the current `traceId` for correlation.
 *
 * All existing model delegates (`this.user`, `this.userRecord`, etc.)
 * continue to work unchanged; the extension only adds new properties.
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly _extended: ExtendedPrismaClient;
  private readonly _logger = new Logger(PrismaService.name);
  private readonly _envSlowQueryThresholdMs: number;
  private readonly _configService: ConfigService;

  constructor(
    configService: ConfigService,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
    @Optional()
    @Inject(MetricsService)
    private readonly _metrics?: MetricsService,
  ) {
    const connectionString = configService.get<string>(EnvKey.DATABASE_URL);
    if (connectionString === undefined) {
      // eslint-disable-next-line error-handling/no-bare-throw-error -- 构造函数在 DI 初始化阶段执行，ApiExceptionFilter 尚未就绪
      throw new Error(
        `Missing required environment variable: ${EnvKey.DATABASE_URL}`,
      );
    }
    // ── Connection budget ───────────────────────────────────────────────
    // A bare `connectionString` leaves the pool unbounded and every wait
    // infinite: when PostgreSQL stops answering, each queued request takes a
    // slot and never gives it back, so the failure spreads from the database
    // to every endpoint. These bounds turn that into a fast
    // `DEPENDENCY_UNAVAILABLE` instead of a 90-second hang.
    //
    // `statement_timeout` is enforced by PostgreSQL, not by the client: the
    // client's own duration is wall clock from send to receive, which cannot
    // tell a slow query from one queued behind a blocked event loop.
    const statementTimeoutMs = readPositiveInt(
      configService,
      EnvKey.DATABASE_STATEMENT_TIMEOUT_MS,
      DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
    );
    const adapter = new PrismaPg({
      connectionString,
      max: readPositiveInt(
        configService,
        EnvKey.DATABASE_POOL_MAX,
        DEFAULT_DATABASE_POOL_MAX,
      ),
      idleTimeoutMillis: readPositiveInt(
        configService,
        EnvKey.DATABASE_POOL_IDLE_TIMEOUT_MS,
        DEFAULT_DATABASE_POOL_IDLE_TIMEOUT_MS,
      ),
      connectionTimeoutMillis: readPositiveInt(
        configService,
        EnvKey.DATABASE_CONNECT_TIMEOUT_MS,
        DEFAULT_DATABASE_CONNECT_TIMEOUT_MS,
      ),
      // Applies to every statement on the connection, including the ones
      // Prisma issues implicitly during transactions.
      options: `-c statement_timeout=${String(statementTimeoutMs)}`,
    });
    super({
      adapter,
      log: [
        'warn' as const,
        'error' as const,
        { emit: 'event' as const, level: 'query' as const },
      ],
    });

    this._configService = configService;
    this._envSlowQueryThresholdMs = Number(
      configService.get<string>(EnvKey.SLOW_QUERY_THRESHOLD_MS),
    );

    // ── Slow-query logging ──────────────────────────────────────────────
    // Every query emits a `QueryEvent` with `duration` (ms).  Only queries
    // above the threshold are forwarded to Winston to avoid log noise.
    // The `query` field contains parameterised SQL (e.g. `SELECT ... WHERE
    // id = $1`) — safe to log.  `params` is deliberately omitted.
    // Cast needed: `extends PrismaClient` defaults `LogOpts` to `never`,
    // making `$on<'query'>` not type-safe. At runtime, the `log` option
    // includes `{ emit: 'event', level: 'query' }` so the event fires.
    (
      this.$on as unknown as (
        event: 'query',
        cb: (e: Prisma.QueryEvent) => void,
      ) => void
    )('query', (e) => {
      // `e.duration` is wall-clock from send to receive, so it includes time the
      // query spent queued behind a blocked event loop. Recording it as a
      // histogram (rather than only as log lines) makes it queryable, and the
      // event-loop lag next to it tells "database slow" from "process starved".
      const labels = prismaQueryLabels(e.query);
      this._metrics?.recordPrismaQuery(
        labels.model,
        labels.operation,
        e.duration / 1000,
      );

      if (e.duration >= this.slowQueryThresholdMs) {
        // pino-native argument order: metadata first, message second.
        // The wording names the event-loop caveat on purpose: on 2026-11-28
        // this line reported 10,714 "slow queries" averaging 28.9 s — all of
        // them primary-key lookups queued behind a wedged main thread, which
        // reads as "the database is slow" and sends readers the wrong way.
        this._logger.warn(
          {
            durationMs: e.duration,
            model: labels.model,
            operation: labels.operation,
            query: e.query,
            target: e.target,
            traceId: getActiveTraceId(),
          },
          'Prisma query exceeded threshold (duration includes event-loop queueing)',
        );
      }
    });

    // ── Extended client for soft-delete variants ───────────────────────
    // `$extends` returns a lightweight wrapper over the same connection;
    // it does NOT open a second pool.
    this._extended = applySoftDeleteExtension(this);
  }

  /**  /**
   * Slow-query threshold: the snapshot value when published, otherwise the
   * environment baseline. Read per query event, so a publish applies to the
   * next query without restarting the pool.
   */
  private get slowQueryThresholdMs(): number {
    return (
      this.runtimeConfig?.getSnapshot().values[
        EnvKey.SLOW_QUERY_THRESHOLD_MS
      ] ?? this._envSlowQueryThresholdMs
    );
  }

  /**
   * Soft-delete-aware query variants for models with `deletedAt`.
   *
   * Each property exposes the `nonDeleted` namespace added by the Prisma
   * client extension.  For example:
   * ```ts
   * await prisma.nonDeleted.user.findMany({ where: { email } });
   * // equivalent to:
   * await prisma.user.findMany({ where: { email, deletedAt: null } });
   * ```
   */
  get nonDeleted() {
    return {
      user: this._extended.user.nonDeleted,
      userRecord: this._extended.userRecord.nonDeleted,
      userReminder: this._extended.userReminder.nonDeleted,
      userDoseLog: this._extended.userDoseLog.nonDeleted,
    };
  }

  async onModuleInit() {
    if (
      this._configService.get<string>(EnvKey.OPENAPI_EXPORT_SKIP_DB_CONNECT) ===
      'true'
    ) {
      return;
    }
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

/**
 * Reads a positive integer from the environment, falling back when absent.
 *
 * A missing or malformed value here means the client was built outside the
 * validated config path (tests, scripts). The fallback matters: leaving the
 * pool unbounded is the one outcome that must never happen, and `undefined`
 * passed to `PrismaPg` silently means "no limit".
 */
function readPositiveInt(
  configService: ConfigService,
  key: EnvKey,
  fallback: number,
): number {
  const raw = Number(configService.get<string>(key));
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}
