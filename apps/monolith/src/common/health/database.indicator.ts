import { Injectable, Logger } from '@nestjs/common';
import {
  HealthIndicatorService,
  type HealthIndicatorResult,
} from '@nestjs/terminus';
import { extractErrorInfo } from '../helpers/errors/error-info.utils.js';
import { now } from '../helpers/format/date-time.utils.js';
import { PrismaService } from '../../prisma/index.js';
import { querySelectOne } from '../../prisma/db.js';

/**
 * 探针自身的硬超时。
 *
 * 为什么必须有：`statement_timeout` 只在 PostgreSQL**收到**语句后才生效，
 * 它管不住「连接池里拿不到连接」这一段。PG 不可达时 `SELECT 1` 会一直等在
 * 池的获取队列里，`/health/ready` 随之从毫秒级变成数十秒的挂起 —— 而就绪
 * 探针的语义是「现在能不能接流量」，它必须比编排器的判定更快给出答案。
 *
 * 取 2 s：大于正常内网往返（亚毫秒），小于编排器常见的 3–5 s 判死窗口。
 */
const PROBE_TIMEOUT_MS = 2_000;

/** 硬超时触发时返回的标记，与正常的探针结果区分开。 */
const TIMED_OUT = Symbol('database-probe-timeout');

/**
 * Database (Prisma/PostgreSQL) health indicator for the terminus health check.
 *
 * Wraps the former `AppService.probeDatabase()` `SELECT 1` check. When
 * `verbose` is set (`/health/deep`) the result also carries the executed probe
 * statement; otherwise only the stable `driver` / `durationMs` diagnostics are
 * emitted.
 */
@Injectable()
export class DatabaseHealthIndicator {
  private readonly logger = new Logger(DatabaseHealthIndicator.name);

  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly prisma: PrismaService,
  ) {}

  async ping(options: { verbose: boolean }): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check('database');
    const startedAt = now().getTime();
    const down = (message: string) =>
      indicator.down({
        message,
        driver: 'prisma',
        ...(options.verbose ? { probe: 'SELECT 1' } : {}),
        durationMs: now().getTime() - startedAt,
      });

    const outcome = await this.withTimeout(
      querySelectOne(this.prisma.db),
      PROBE_TIMEOUT_MS,
    );

    if (outcome === TIMED_OUT) {
      this.logger.error(
        {},
        `Database health probe timed out after ${String(PROBE_TIMEOUT_MS)}ms`,
      );
      return down(
        `Database probe timed out after ${String(PROBE_TIMEOUT_MS)}ms`,
      );
    }

    if (!outcome.ok) {
      const { message: reason, stack } = extractErrorInfo(outcome.error);
      this.logger.error({ stack }, `Database health probe failed: ${reason}`);
      return down(reason);
    }

    return indicator.up({
      driver: 'prisma',
      ...(options.verbose ? { probe: 'SELECT 1' } : {}),
      durationMs: now().getTime() - startedAt,
    });
  }

  /**
   * 给探针套一层硬超时，超时返回 {@link TIMED_OUT} 而不是抛错。
   *
   * 用 `Promise.race` 而不是 `AbortController`：探针查询不接 signal，
   * 能做的只是「探针不再等它」。底层查询由 `statement_timeout` 与池的
   * `connectionTimeoutMillis` 兜底，不会永久占用连接。
   *
   * 不抛 `Error` 是刻意的：这条路径的结论是「探针认为依赖不可用」，属于
   * 正常判定而不是异常控制流；用返回值表达，调用方无需 try-catch 去猜
   * 超时与真实失败的区别。
   */
  private async withTimeout<T>(
    operation: Promise<T>,
    timeoutMs: number,
  ): Promise<
    { ok: true; value: T } | { ok: false; error: unknown } | typeof TIMED_OUT
  > {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => {
        resolve(TIMED_OUT);
      }, timeoutMs);
    });

    try {
      const raced = await Promise.race([
        operation.then(
          (value) => ({ ok: true as const, value }),
          (error: unknown) => ({ ok: false as const, error }),
        ),
        timeout,
      ]);
      return raced;
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}
