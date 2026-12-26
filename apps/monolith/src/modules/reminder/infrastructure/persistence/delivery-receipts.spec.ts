import { DeliveryReceiptsService } from '../../infrastructure/persistence/delivery-receipts.js';
import type { PrismaService } from '../../../../prisma/index.js';
import type { RemindersOwnership } from '../../application/use_cases/ownership.js';
import type { RemindersMapper } from '../../application/read_models/mapper.js';
import type { Cache } from 'cache-manager';
import { errAsync, okAsync } from '../../../../common/result/index.js';
import { createDomainFailure } from '../../../../common/result/index.js';
import type {
  DomainFailure,
  ResultAsync,
} from '../../../../common/result/index.js';
import type { ReminderDeliveryReceiptDto } from '../../application/ports/delivery-receipt.js';

/** Unwraps a ResultAsync, failing the test when it is an Err. */
async function unwrapOk<T>(result: ResultAsync<T, DomainFailure>): Promise<T> {
  const outcome = await result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
  if (!outcome.ok) {
    throw new Error(`Expected ok result, got ${outcome.error.code}`);
  }
  return outcome.value;
}

function buildCollection() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    first: vi.fn(),
    createAndCount: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.createAndCount.mockResolvedValue(1);
  return collection;
}

function buildPrisma() {
  const deliveries = buildCollection();
  const profiles = buildCollection();
  profiles.first.mockResolvedValue({ timezone: null });
  return {
    orm: {
      UserReminderDelivery: deliveries,
      UserProfile: profiles,
    },
    deliveries,
    profiles,
  };
}

function buildOwnership() {
  return {
    ensureOwnedByUser: vi.fn().mockReturnValue(
      okAsync({
        userId: 'user-1',
        startDate: null,
        endDate: null,
      }),
    ),
  };
}

function buildMapper() {
  return {
    toDeliveryItem: vi.fn((row: Record<string, unknown>) => ({
      id: row['id'],
      reminderId: row['reminderId'],
      deviceId: row['deviceId'],
      channel: row['channel'],
      status: row['status'],
      scheduledFor: (row['scheduledFor'] as Date).toISOString(),
      deliveredAt: row['deliveredAt']
        ? (row['deliveredAt'] as Date).toISOString()
        : null,
      errorMessage: row['errorMessage'],
      createdAt: (row['createdAt'] as Date).toISOString(),
    })),
  };
}

function buildCache() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn((key: string) => Promise.resolve(store.get(key))),
    set: vi.fn((key: string, value: string, _ttl?: number) => {
      store.set(key, value);
      return Promise.resolve(value);
    }),
    del: vi.fn((key: string) => {
      store.delete(key);
      return Promise.resolve();
    }),
  };
}

const DELIVERY_ROW = {
  id: 'delivery-1',
  reminderId: 'reminder-1',
  deviceId: null,
  channel: 'local',
  status: 'delivered',
  scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
  deliveredAt: new Date('2026-07-20T00:30:05.000Z'),
  errorMessage: null,
  createdAt: new Date('2026-07-20T00:30:05.000Z'),
};

describe('DeliveryReceiptsService', () => {
  let service: DeliveryReceiptsService;
  let prisma: ReturnType<typeof buildPrisma>;
  let ownership: ReturnType<typeof buildOwnership>;
  let mapper: ReturnType<typeof buildMapper>;
  let cache: ReturnType<typeof buildCache>;

  const dto: ReminderDeliveryReceiptDto = {
    reminderId: 'reminder-1',
    scheduledDate: '2026-07-20',
    scheduledTime: '08:30',
  };

  beforeEach(() => {
    prisma = buildPrisma();
    ownership = buildOwnership();
    mapper = buildMapper();
    cache = buildCache();

    service = new DeliveryReceiptsService(
      prisma as unknown as PrismaService,
      ownership as unknown as RemindersOwnership,
      mapper as unknown as RemindersMapper,
      cache as unknown as Cache,
    );
  });

  // ── recordLocalReceipt ──────────────────────────────────────────

  it('writes a local delivered row using the default timezone when profile tz is null', async () => {
    prisma.profiles.first.mockResolvedValue({ timezone: null });
    prisma.deliveries.first
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(DELIVERY_ROW);

    const item = await unwrapOk(service.recordLocalReceipt('user-1', dto));

    expect(ownership.ensureOwnedByUser).toHaveBeenCalledWith(
      'user-1',
      'reminder-1',
    );
    expect(prisma.deliveries.createAndCount).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          userId: 'user-1',
          reminderId: 'reminder-1',
          channel: 'local',
          status: 'delivered',
          // Asia/Shanghai 08:30 → UTC 00:30（截断到分钟）
          scheduledFor: new Date('2026-07-20T00:30:00.000Z'),
          deliveredAt: expect.any(Date),
        }),
      ],
      {
        onConflict: 'skip',
        conflictOn: ['userId', 'reminderId', 'scheduledFor', 'channel'],
      },
    );
    expect(item.id).toBe('delivery-1');
    expect(item.channel).toBe('local');
    expect(item.status).toBe('delivered');
  });

  it('converts wall clock to UTC using the profile timezone', async () => {
    prisma.profiles.first.mockResolvedValue({
      timezone: 'America/New_York',
    });
    prisma.deliveries.first
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(DELIVERY_ROW);

    await unwrapOk(service.recordLocalReceipt('user-1', dto));

    expect(prisma.deliveries.createAndCount).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          // America/New_York（7月 UTC-4）08:30 → UTC 12:30
          scheduledFor: new Date('2026-07-20T12:30:00.000Z'),
        }),
      ],
      {
        onConflict: 'skip',
        conflictOn: ['userId', 'reminderId', 'scheduledFor', 'channel'],
      },
    );
  });

  it('returns the existing local row without writing on duplicate receipt', async () => {
    prisma.deliveries.first.mockResolvedValue(DELIVERY_ROW);

    const item = await unwrapOk(service.recordLocalReceipt('user-1', dto));

    expect(prisma.deliveries.createAndCount).not.toHaveBeenCalled();
    expect(item.id).toBe('delivery-1');
  });

  it('returns the same row without error when concurrent double-reports race on createMany', async () => {
    // 并发双报：两个请求都在 createMany 前读到 null；第二个 createMany 命中
    // 唯一约束去重（count: 0），行仍由兜底读取返回，不抛错、不重复写入。
    prisma.deliveries.first
      .mockResolvedValueOnce(null) // 请求 A 首次查找
      .mockResolvedValueOnce(null) // 请求 B 首次查找
      .mockResolvedValueOnce(DELIVERY_ROW) // A 写后兜底读取
      .mockResolvedValueOnce(DELIVERY_ROW); // B 写后兜底读取
    prisma.deliveries.createAndCount
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0);

    const [first, second] = await Promise.all([
      unwrapOk(service.recordLocalReceipt('user-1', dto)),
      unwrapOk(service.recordLocalReceipt('user-1', dto)),
    ]);

    expect(prisma.deliveries.createAndCount).toHaveBeenCalledTimes(2);
    expect(first.id).toBe('delivery-1');
    expect(second.id).toBe('delivery-1');
  });

  it('propagates an ownership failure without any writes', async () => {
    ownership.ensureOwnedByUser.mockReturnValue(
      errAsync(
        createDomainFailure({
          kind: 'not_found',
          code: 'RESOURCE_NOT_FOUND',
        }),
      ),
    );

    const outcome = await service.recordLocalReceipt('user-1', dto).match(
      (value) => ({ ok: true as const, value }),
      (error) => ({ ok: false as const, error }),
    );

    expect(outcome).toMatchObject({
      ok: false,
      error: { kind: 'not_found', code: 'RESOURCE_NOT_FOUND' },
    });
    expect(prisma.profiles.first).not.toHaveBeenCalled();
    expect(prisma.deliveries.first).not.toHaveBeenCalled();
    expect(prisma.deliveries.createAndCount).not.toHaveBeenCalled();
  });

  // ── reportLocalCapability ───────────────────────────────────────

  it('persists the capability state with the 14-day TTL and returns it', async () => {
    const outcome = await service
      .reportLocalCapability('user-1', 'active')
      .match(
        (value) => ({ ok: true as const, value }),
        (error) => ({ ok: false as const, error }),
      );

    expect(cache.set).toHaveBeenCalledWith(
      'reminder:local-capability:user-1',
      'active',
      1_209_600_000,
    );
    expect(outcome).toEqual({ ok: true, value: { state: 'active' } });
  });

  it('rethrows a cache write failure instead of reporting success', async () => {
    cache.set.mockRejectedValue(new Error('redis unavailable'));

    await expect(
      service.reportLocalCapability('user-1', 'active'),
    ).rejects.toThrow('redis unavailable');
  });
});
