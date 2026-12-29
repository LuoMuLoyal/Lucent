import { AdminRole, UserStatus } from '../../../../common/contracts/prisma.js';
import type { ConfigService } from '@nestjs/config';
import type {
  PostgresExtensionProbeService,
  PrismaService,
} from '../../../../prisma/index.js';
import type { AuditLogService } from '../../../audit-log/index.js';
import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import type { RuntimeConfigPort } from '../../../../config/runtime/runtime-config.types.js';
import { AdminConsoleService } from './console.service.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    offset: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    aggregate: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.offset.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  return collection;
}

function buildPrisma() {
  const user = buildCollection();
  const userProductEventLog = buildCollection();
  const adminUser = buildCollection();
  adminUser.all.mockResolvedValue([]);
  adminUser.first.mockResolvedValue(null);
  return {
    orm: {
      User: user,
      UserProductEventLog: userProductEventLog,
      AdminUser: adminUser,
    },
    user,
    userProductEventLog,
    adminUser,
  };
}

describe('AdminConsoleService', () => {
  let prisma: ReturnType<typeof buildPrisma>;
  let auditLogService: { listEntries: ReturnType<typeof vi.fn> };
  let configValues: Record<string, string>;
  /** Keys the (fake) published document declares; everything else falls back. */
  let runtimeValues: Record<string, unknown>;
  let service: AdminConsoleService;

  beforeEach(() => {
    prisma = buildPrisma();
    auditLogService = { listEntries: vi.fn() };
    configValues = {};
    runtimeValues = {};
    const runtime: RuntimeConfigPort = {
      getSnapshot: () => ({
        values: runtimeValues as never,
        version: 'test#1',
        source: 'remote',
        revision: 'test',
        seq: 1,
      }),
      getVersion: () => 'test#1',
      applyDocument: () => ({ ok: true, version: 'test#1', changed: [] }),
      subscribe: () => () => undefined,
    };
    const configService = {
      get: (key: string) => configValues[key],
    };
    const healthCheckService = {
      check: vi.fn().mockResolvedValue({
        status: 'ok',
        info: { app: { status: 'up' } },
        error: {},
        details: {
          app: { status: 'up' },
          database: { status: 'up', durationMs: 3 },
          cache: { status: 'up', durationMs: 1 },
        },
      }),
    };
    const appInfo = { info: vi.fn() };
    const database = { ping: vi.fn() };
    const cache = { ping: vi.fn() };
    const postgresExtensions = {
      probe: vi.fn().mockResolvedValue({
        ok: true,
        extensions: { vector: true, pg_trgm: true, zhparser: false },
        errorMessage: null,
      }),
    };
    service = new AdminConsoleService(
      prisma as unknown as PrismaService,
      auditLogService as unknown as AuditLogService,
      configService as unknown as ConfigService,
      healthCheckService as never,
      appInfo as never,
      database as never,
      cache as never,
      postgresExtensions as unknown as PostgresExtensionProbeService,
      runtime,
    );
  });

  it('reports sidecar flags and deep health without endpoints or keys', async () => {
    configValues = {
      [EnvKey.LIGHTRAG_ENABLED]: 'true',
      [EnvKey.SEMANTICA_ENABLED]: 'false',
      [EnvKey.MEM0_ENABLED]: 'false',
      [EnvKey.VECTOR_PROVIDER]: 'pgvector',
    };

    const status = await service.getDependencies();

    expect(status.lightrag.enabled).toBe(true);
    // LIGHTRAG requires AI_PROVIDER; unset AI → blocked even when toggle is on.
    expect(status.lightrag.status).toBe('blocked');
    expect(status.lightrag.operatorMessage).toMatch(/required capabilities/i);
    expect(status.semantica.enabled).toBe(false);
    expect(status.semantica.status).toBe('inactive');
    expect(status.semantica.userMessage).toMatch(/not enabled/i);
    expect(status.mem0.enabled).toBe(false);
    expect(status.mem0.enableHint).toContain('MEM0_ENABLED');
    expect(status.postgresExtensions.status).toBe('degraded');
    expect(status.postgresExtensions.extensions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'zhparser', present: false }),
        expect.objectContaining({ name: 'vector', present: true }),
      ]),
    );
    expect(status.capabilities.some((c) => c.id === 'lightrag' && c.declared === true)).toBe(
      true,
    );
    expect(
      status.capabilities.every(
        (c) =>
          typeof c.operatorMessage === 'string' &&
          c.operatorMessage.length > 0 &&
          'status' in c,
      ),
    ).toBe(true);
    expect(status.health.status).toBe('ok');
    expect(status.health.details['database']?.status).toBe('up');
    expect(typeof status.generatedAt).toBe('string');
    expect(JSON.stringify(status)).not.toContain('redis://');
    expect(JSON.stringify(status)).not.toContain('postgresql://');
    expect(JSON.stringify(status)).not.toContain('DATABASE_URL');
  });

  it('reports the flags published in the snapshot over the environment', async () => {
    configValues = {
      [EnvKey.LIGHTRAG_ENABLED]: 'true',
      [EnvKey.SEMANTICA_ENABLED]: 'true',
      [EnvKey.MEM0_ENABLED]: 'true',
    };
    runtimeValues = {
      [EnvKey.LIGHTRAG_ENABLED]: false,
      [EnvKey.SEMANTICA_ENABLED]: false,
      [EnvKey.MEM0_ENABLED]: false,
    };

    const status = await service.getDependencies();

    expect(status.lightrag.enabled).toBe(false);
    expect(status.semantica.enabled).toBe(false);
    expect(status.mem0.enabled).toBe(false);
  });

  it('returns aggregate metrics without user-level details', async () => {
    prisma.user.aggregate
      .mockResolvedValueOnce({ n: 8 })
      .mockResolvedValueOnce({ n: 2 })
      .mockResolvedValueOnce({ n: 3 });
    prisma.userProductEventLog.aggregate.mockResolvedValue({ n: 17 });

    const result = await service.getOverview();

    expect(result.users).toEqual({
      total: 10,
      active: 8,
      suspended: 2,
      newLast30Days: 3,
    });
    expect(result.productEventLogLast24Hours).toBe(17);
    expect(result).not.toHaveProperty('userIds');
    expect(prisma.user.where).toHaveBeenCalledWith({
      deletedAt: null,
      status: UserStatus.active,
    });
  });

  it('filters user summaries, bounds the page, and omits health profile fields', async () => {
    const createdAt = new Date('2026-10-01T12:00:00.000Z');
    prisma.user.all.mockResolvedValue([
      {
        id: 'user-1',
        email: 'amy@example.com',
        nickname: 'Amy',
        status: UserStatus.active,
        isEmailVerified: true,
        createdAt,
        lastLoginAt: null,
      },
    ]);
    prisma.user.aggregate.mockResolvedValue({ n: 1 });
    prisma.adminUser.all.mockResolvedValue([
      { userId: 'user-1', role: AdminRole.EDITOR },
    ]);

    const result = await service.listUsers({
      page: 2,
      limit: 10,
      q: 'amy',
      status: UserStatus.active,
    });

    expect(result).toMatchObject({
      total: 1,
      page: 2,
      limit: 10,
      items: [
        {
          id: 'user-1',
          email: 'amy@example.com',
          status: UserStatus.active,
          adminRole: AdminRole.EDITOR,
        },
      ],
    });
    expect(result.items[0]).not.toHaveProperty('profile');
    expect(prisma.adminUser.where).toHaveBeenCalledWith(expect.any(Function));
    expect(prisma.user.where).toHaveBeenCalledWith({ deletedAt: null });
    expect(prisma.user.where).toHaveBeenCalledWith({
      status: UserStatus.active,
    });
    expect(prisma.user.where).toHaveBeenCalledWith(expect.any(Function));
    expect(prisma.user.offset).toHaveBeenCalledWith(10);
    expect(prisma.user.limit).toHaveBeenCalledWith(10);
  });

  it('returns null for deleted or unknown user IDs', async () => {
    prisma.user.first.mockResolvedValue(null);

    await expect(service.getUser('missing')).resolves.toBeNull();
    expect(prisma.user.where).toHaveBeenCalledWith({
      id: 'missing',
      deletedAt: null,
    });
    expect(prisma.user.where).toHaveBeenCalledWith(expect.any(Function));
  });

  it('delegates filtered audit pagination to AuditLogService', async () => {
    const page = { items: [], total: 0, page: 1, limit: 20 };
    auditLogService.listEntries.mockResolvedValue(page);

    await expect(
      service.listAuditLogs({
        page: 1,
        limit: 20,
        actorUserId: 'user-1',
        action: 'admin.update',
        resourceType: 'user',
      }),
    ).resolves.toEqual(page);
    expect(auditLogService.listEntries).toHaveBeenCalledWith({
      page: 1,
      limit: 20,
      userId: 'user-1',
      action: 'admin.update',
      resourceType: 'user',
    });
    expect(prisma.user.all).not.toHaveBeenCalled();
  });

  it('attaches actor emails to audit log rows', async () => {
    auditLogService.listEntries.mockResolvedValue({
      items: [
        {
          id: 'log-1',
          userId: 'user-1',
          action: 'admin.update',
          resourceType: 'user',
          resourceId: 'target-1',
          createdAt: '2026-01-16T08:30:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    });
    prisma.user.all.mockResolvedValue([
      { id: 'user-1', email: 'ops@example.com' },
    ]);

    await expect(
      service.listAuditLogs({ page: 1, limit: 20 }),
    ).resolves.toEqual({
      items: [
        {
          id: 'log-1',
          actorUserId: 'user-1',
          actorEmail: 'ops@example.com',
          action: 'admin.update',
          resourceType: 'user',
          resourceId: 'target-1',
          createdAt: '2026-01-16T08:30:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    });
    const filter = prisma.user.where.mock.calls.at(-1)?.[0] as (
      row: unknown,
    ) => unknown;
    const inFn = vi.fn(() => 'condition');
    filter({ id: { in: inFn } });
    expect(inFn).toHaveBeenCalledWith(['user-1']);
  });
});
