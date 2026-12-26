import type { ConfigService } from '@nestjs/config';

const mocks = vi.hoisted(() => {
  const poolOptions: unknown[] = [];
  const dbConnect = vi.fn();
  const dbClose = vi.fn();
  return { poolOptions, dbConnect, dbClose };
});

vi.mock('pg', () => ({
  Pool: class MockPool {
    readonly options: unknown;
    end = vi.fn().mockResolvedValue(undefined);
    constructor(options: unknown) {
      this.options = options;
      mocks.poolOptions.push(options);
    }
  },
}));

vi.mock('./db.js', () => ({
  createLucentDb: vi.fn(() => ({
    connect: mocks.dbConnect,
    close: mocks.dbClose,
    orm: { public: { User: { where: vi.fn() } } },
  })),
}));

vi.mock('./query-observer.js', () => ({
  createQueryObserver: vi.fn(() => ({ name: 'lucent-query-observer' })),
}));

import { PrismaService } from './prisma.service.js';

const DB_URL = 'postgresql://user:pass@localhost:5432/test';

function makeConfigService(
  overrides: Partial<Record<string, string | number | undefined>> = {},
): ConfigService {
  const values: Record<string, string | number | undefined> = {
    DATABASE_URL: DB_URL,
    SLOW_QUERY_THRESHOLD_MS: '500',
    ...overrides,
  };
  return {
    get: vi.fn((key: string) =>
      Object.hasOwn(values, key) ? values[key] : process.env[key],
    ),
  } as unknown as ConfigService;
}

describe('PrismaService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.poolOptions.length = 0;
  });

  it('throws when DATABASE_URL is missing', () => {
    const config = makeConfigService({ DATABASE_URL: undefined });
    expect(() => new PrismaService(config)).toThrow(
      'Missing required environment variable: DATABASE_URL',
    );
  });

  it('creates the LucentDb on a bounded pool', () => {
    const config = makeConfigService({
      DATABASE_POOL_MAX: '12',
      DATABASE_STATEMENT_TIMEOUT_MS: '9000',
    });
    const service = new PrismaService(config);

    expect(mocks.poolOptions[0]).toMatchObject({
      connectionString: DB_URL,
      max: 12,
      options: '-c statement_timeout=9000',
    });
    expect(service.orm).toBeDefined();
  });

  it('connects on init and closes the db and pool on destroy', async () => {
    const service = new PrismaService(makeConfigService());

    await service.onModuleInit();
    expect(mocks.dbConnect).toHaveBeenCalledTimes(1);

    await service.onModuleDestroy();
    expect(mocks.dbClose).toHaveBeenCalledTimes(1);
  });

  it('skips init when openapi export is offline', async () => {
    const service = new PrismaService(
      makeConfigService({ OPENAPI_EXPORT_SKIP_DB_CONNECT: 'true' }),
    );

    await service.onModuleInit();
    expect(mocks.dbConnect).not.toHaveBeenCalled();
  });
});
