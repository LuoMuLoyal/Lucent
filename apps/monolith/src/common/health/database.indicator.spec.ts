import { Logger } from '@nestjs/common';
import type { HealthIndicatorService } from '@nestjs/terminus';
import type { PrismaService } from '../../prisma/index.js';
import { DatabaseHealthIndicator } from './database.indicator.js';

/**
 * 用假 `HealthIndicatorService` 捕获 `up` / `down` 的调用与入参。
 * terminus 的真实实现依赖 `HealthCheckService` 的内部状态，单测里没必要拉进来。
 */
function createIndicatorDouble() {
  const up = vi.fn((details: Record<string, unknown>) => ({
    database: { status: 'up', ...details },
  }));
  const down = vi.fn((details: Record<string, unknown>) => ({
    database: { status: 'down', ...details },
  }));
  return {
    check: vi.fn(() => ({ up, down })),
    up,
    down,
  };
}

function createHarness(query: () => Promise<unknown>) {
  const indicatorDouble = createIndicatorDouble();
  const chain = {
    returnsRow: () => chain,
    build: () => ({}),
  };
  const prisma = {
    db: {
      raw: { sql: vi.fn(() => chain) },
      query: vi.fn(query),
    },
  };
  const indicator = new DatabaseHealthIndicator(
    indicatorDouble as unknown as HealthIndicatorService,
    prisma as unknown as PrismaService,
  );
  return { indicator, indicatorDouble, prisma };
}

describe('DatabaseHealthIndicator', () => {
  beforeEach(() => {
    // 失败路径会打 error 日志，测试里静音，避免污染输出
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports up after a successful SELECT 1', async () => {
    const { indicator, indicatorDouble } = createHarness(() =>
      Promise.resolve([{ ok: 1 }]),
    );

    const result = await indicator.ping({ verbose: false });

    expect(result).toMatchObject({ database: { status: 'up' } });
    expect(indicatorDouble.down).not.toHaveBeenCalled();
  });

  it('carries the probe statement only in verbose mode', async () => {
    const { indicator } = createHarness(() => Promise.resolve([]));

    const quiet = await indicator.ping({ verbose: false });
    const verbose = await indicator.ping({ verbose: true });

    expect(quiet['database']).not.toHaveProperty('probe');
    expect(verbose['database']).toMatchObject({ probe: 'SELECT 1' });
  });

  it('reports down when the query rejects (PostgreSQL unreachable)', async () => {
    const { indicator } = createHarness(() =>
      Promise.reject(new Error('ECONNREFUSED')),
    );

    const result = await indicator.ping({ verbose: false });

    expect(result).toMatchObject({ database: { status: 'down' } });
  });

  /**
   * 回归守卫：`statement_timeout` 只在 PostgreSQL **收到**语句后才生效，
   * 管不住「连接池里拿不到连接」。没有探针自身的硬超时，`/health/ready`
   * 会随 PG 不可达而挂起数十秒，而不是立刻报 503。
   */
  it('times out instead of hanging when the query never settles', async () => {
    const { indicator } = createHarness(
      () => new Promise<never>(() => undefined),
    );

    const startedAt = Date.now();
    const result = await indicator.ping({ verbose: false });
    const elapsed = Date.now() - startedAt;

    expect(result).toMatchObject({ database: { status: 'down' } });
    // 硬超时 2000ms，留余量证明它没有走到「无限等待」
    expect(elapsed).toBeLessThan(4_000);
  }, 15_000);
});
