import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import {
  DEFAULT_DATABASE_CONNECT_TIMEOUT_MS,
  DEFAULT_DATABASE_POOL_IDLE_TIMEOUT_MS,
  DEFAULT_DATABASE_POOL_MAX,
  DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
} from '../config/app-defaults.constants.js';
import { EnvKey } from '../config/env/env-keys.enum.js';
import { RuntimeConfigService } from '../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../config/runtime/runtime-config.types.js';
import { MetricsService } from '../common/metrics/metrics.service.js';
import { createLucentDb, type LucentDb } from './db.js';
import { createQueryObserver } from './query-observer.js';

/**
 * NestJS wrapper around the Prisma 8 PostgreSQL client.
 *
 * The service owns one bounded `pg.Pool` and exposes the contract-typed
 * `LucentDb` through {@link db} / {@link orm}. Slow-query logging and metrics
 * run as Prisma 8 middleware on the same pool.
 */
@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly _logger = new Logger(PrismaService.name);
  private readonly _envSlowQueryThresholdMs: number;
  private readonly _configService: ConfigService;
  private readonly _pool: Pool;
  readonly db: LucentDb;

  /** Prisma 8 ORM collections for the `public` namespace. */
  get orm() {
    return this.db.orm.public;
  }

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
    const poolMax = readPositiveInt(
      configService,
      EnvKey.DATABASE_POOL_MAX,
      DEFAULT_DATABASE_POOL_MAX,
    );
    const idleTimeoutMillis = readPositiveInt(
      configService,
      EnvKey.DATABASE_POOL_IDLE_TIMEOUT_MS,
      DEFAULT_DATABASE_POOL_IDLE_TIMEOUT_MS,
    );
    const connectionTimeoutMillis = readPositiveInt(
      configService,
      EnvKey.DATABASE_CONNECT_TIMEOUT_MS,
      DEFAULT_DATABASE_CONNECT_TIMEOUT_MS,
    );
    const statementTimeoutOption = `-c statement_timeout=${String(statementTimeoutMs)}`;

    this._configService = configService;
    this._envSlowQueryThresholdMs = Number(
      configService.get<string>(EnvKey.SLOW_QUERY_THRESHOLD_MS),
    );

    this._pool = new Pool({
      connectionString,
      max: poolMax,
      idleTimeoutMillis,
      connectionTimeoutMillis,
      options: statementTimeoutOption,
    });
    this.db = createLucentDb({
      pool: this._pool,
      middleware: [
        createQueryObserver({
          logger: this._logger,
          getThresholdMs: () => this.slowQueryThresholdMs,
          ...(this._metrics !== undefined ? { metrics: this._metrics } : {}),
        }),
      ],
      log: {
        info: (message) => {
          this._logger.log(message);
        },
        warn: (message) => {
          this._logger.warn(message);
        },
        error: (message) => {
          this._logger.error(message);
        },
      },
    });
  }

  /**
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

  async onModuleInit() {
    if (
      this._configService.get<string>(EnvKey.OPENAPI_EXPORT_SKIP_DB_CONNECT) ===
      'true'
    ) {
      return;
    }
    await this.db.connect();
  }

  async onModuleDestroy() {
    await this.db.close();
    await this._pool.end();
  }
}

/**
 * Reads a positive integer from the environment, falling back when absent.
 *
 * A missing or malformed value here means the client was built outside the
 * validated config path (tests, scripts). The fallback matters: leaving the
 * pool unbounded is the one outcome that must never happen.
 */
function readPositiveInt(
  configService: ConfigService,
  key: EnvKey,
  fallback: number,
): number {
  const raw = Number(configService.get<string>(key));
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}
