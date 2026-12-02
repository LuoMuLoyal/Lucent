import type { ConfigService } from '@nestjs/config';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import { ThrottlerConfigService } from './throttler.config.js';

/** Extract the object variant of ThrottlerModuleOptions for property access. */
type ObjectThrottlerOptions = Extract<
  ThrottlerModuleOptions,
  { throttlers: unknown }
>;

// Flag to make the mock Redis constructor throw — set per test.
const mockState = vi.hoisted(() => ({ shouldThrowOnConstruct: false }));

/** Shared mock Redis instance methods. */
const mockRedisInstance = {
  pttl: vi.fn(),
  incr: vi.fn(),
  pexpire: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
};

vi.mock('ioredis', () => {
  // Must use a class (not arrow fn) so `new Redis(url)` works
  class MockRedis {
    pttl = mockRedisInstance.pttl;
    incr = mockRedisInstance.incr;
    pexpire = mockRedisInstance.pexpire;
    set = mockRedisInstance.set;
    del = mockRedisInstance.del;

    constructor() {
      if (mockState.shouldThrowOnConstruct) {
        throw new Error('ECONNREFUSED');
      }
    }
  }
  return { default: MockRedis };
});

describe('ThrottlerConfigService', () => {
  function createConfigService(
    redisUrl: string | undefined,
  ): ThrottlerConfigService {
    const mockConfig = {
      get: vi.fn((key: string) => {
        if (key === 'REDIS_URL') return redisUrl;
        return undefined;
      }),
    } as unknown as ConfigService;
    return new ThrottlerConfigService(mockConfig);
  }

  it('uses THROTTLE_TTL_MS and THROTTLE_LIMIT as the baseline', async () => {
    const mockConfig = {
      get: vi.fn((key: string) => {
        if (key === 'REDIS_URL') return undefined;
        if (key === 'THROTTLE_TTL_MS') return '120000';
        if (key === 'THROTTLE_LIMIT') return '250';
        return undefined;
      }),
    } as unknown as ConfigService;
    const options = (await new ThrottlerConfigService(
      mockConfig,
    ).createThrottlerOptions()) as ObjectThrottlerOptions;

    expect(options.throttlers[0]).toMatchObject({
      ttl: 120_000,
      limit: 250,
    });
  });

  beforeEach(() => {
    vi.resetAllMocks();
    mockState.shouldThrowOnConstruct = false;
  });

  afterEach(() => {
    mockState.shouldThrowOnConstruct = false;
  });

  // ── createThrottlerOptions without REDIS_URL ───────────────────────────

  it('falls back to in-memory storage when REDIS_URL is missing', async () => {
    const service = createConfigService(undefined);
    const options =
      (await service.createThrottlerOptions()) as ObjectThrottlerOptions;

    expect(options.throttlers).toEqual([{ ttl: 60_000, limit: 100 }]);
    expect(options.storage).toBeUndefined();
  });

  // ── createThrottlerOptions with REDIS_URL ──────────────────────────────

  it('creates a Redis-backed storage when REDIS_URL is set', async () => {
    const service = createConfigService('redis://127.0.0.1:6379');
    const options =
      (await service.createThrottlerOptions()) as ObjectThrottlerOptions;

    expect(options.throttlers).toEqual([{ ttl: 60_000, limit: 100 }]);
    expect(options.storage).toBeDefined();
    expect(typeof options.storage?.increment).toBe('function');
  });

  it('falls back to in-memory storage when Redis constructor throws', async () => {
    mockState.shouldThrowOnConstruct = true;

    const service = createConfigService('redis://127.0.0.1:6379');
    const options =
      (await service.createThrottlerOptions()) as ObjectThrottlerOptions;

    expect(options.throttlers).toEqual([{ ttl: 60_000, limit: 100 }]);
    expect(options.storage).toBeUndefined();
  });

  // ── RedisThrottlerStorage.increment ─────────────────────────────────────

  describe('RedisThrottlerStorage.increment', () => {
    it('returns blocked record when block key is active', async () => {
      // pttl(blockKey) returns positive → still blocked
      mockRedisInstance.pttl.mockResolvedValueOnce(5000);

      const service = createConfigService('redis://127.0.0.1:6379');
      const options =
        (await service.createThrottlerOptions()) as ObjectThrottlerOptions;
      const storage = options.storage!;

      const result = await storage.increment(
        'key-1',
        60_000,
        100,
        10_000,
        'default',
      );

      expect(result.isBlocked).toBe(true);
      expect(result.totalHits).toBe(100);
      expect(result.timeToBlockExpire).toBe(5000);
      expect(mockRedisInstance.incr).not.toHaveBeenCalled();
    });

    it('creates and increments a new counter on first hit', async () => {
      // 1st pttl: block check → not blocked; 2nd pttl: timeToExpire
      mockRedisInstance.pttl
        .mockResolvedValueOnce(-1)
        .mockResolvedValueOnce(60_000);
      mockRedisInstance.incr.mockResolvedValueOnce(1);
      mockRedisInstance.pexpire.mockResolvedValueOnce(1);

      const service = createConfigService('redis://127.0.0.1:6379');
      const options =
        (await service.createThrottlerOptions()) as ObjectThrottlerOptions;
      const storage = options.storage!;

      const result = await storage.increment(
        'key-2',
        60_000,
        100,
        10_000,
        'default',
      );

      expect(result.totalHits).toBe(1);
      expect(result.isBlocked).toBe(false);
      expect(result.timeToExpire).toBe(60_000);
      expect(mockRedisInstance.pexpire).toHaveBeenCalledWith(
        'throttler:default:key-2',
        60_000,
      );
    });

    it('does not call pexpire on subsequent hits', async () => {
      // 1st pttl: block check → not blocked; 2nd pttl: remaining TTL
      mockRedisInstance.pttl
        .mockResolvedValueOnce(-1)
        .mockResolvedValueOnce(45_000);
      mockRedisInstance.incr.mockResolvedValueOnce(5);

      const service = createConfigService('redis://127.0.0.1:6379');
      const options =
        (await service.createThrottlerOptions()) as ObjectThrottlerOptions;
      const storage = options.storage!;

      const result = await storage.increment(
        'key-3',
        60_000,
        100,
        10_000,
        'default',
      );

      expect(result.totalHits).toBe(5);
      expect(result.isBlocked).toBe(false);
      expect(result.timeToExpire).toBe(45_000);
      expect(mockRedisInstance.pexpire).not.toHaveBeenCalled();
    });

    it('blocks when counter exceeds limit', async () => {
      // pttl: block check → not blocked
      mockRedisInstance.pttl.mockResolvedValueOnce(-1);
      mockRedisInstance.incr.mockResolvedValueOnce(101); // over limit
      mockRedisInstance.set.mockResolvedValueOnce('OK');
      mockRedisInstance.del.mockResolvedValueOnce(1);

      const service = createConfigService('redis://127.0.0.1:6379');
      const options =
        (await service.createThrottlerOptions()) as ObjectThrottlerOptions;
      const storage = options.storage!;

      const result = await storage.increment(
        'key-4',
        60_000,
        100,
        10_000,
        'default',
      );

      expect(result.isBlocked).toBe(true);
      expect(result.totalHits).toBe(101);
      expect(result.timeToExpire).toBe(0);
      expect(result.timeToBlockExpire).toBe(10_000);
      expect(mockRedisInstance.set).toHaveBeenCalledWith(
        'throttler:default:key-4:blocked',
        '1',
        'PX',
        10_000,
      );
      expect(mockRedisInstance.del).toHaveBeenCalledWith(
        'throttler:default:key-4',
      );
    });

    it('falls back to ttl when pttl returns non-positive on first hit', async () => {
      // 1st pttl: block check → not blocked; 2nd pttl: non-positive → fallback to ttl
      mockRedisInstance.pttl
        .mockResolvedValueOnce(-1)
        .mockResolvedValueOnce(-1);
      mockRedisInstance.incr.mockResolvedValueOnce(1);
      mockRedisInstance.pexpire.mockResolvedValueOnce(1);

      const service = createConfigService('redis://127.0.0.1:6379');
      const options =
        (await service.createThrottlerOptions()) as ObjectThrottlerOptions;
      const storage = options.storage!;

      const result = await storage.increment(
        'key-5',
        30_000,
        100,
        10_000,
        'default',
      );

      // pttl returns -1 → falls back to ttl (30_000)
      expect(result.timeToExpire).toBe(30_000);
    });
  });

  // ── Runtime degradation (D2) ────────────────────────────────────────────
  //
  // 2026-11-28: stopping Redis made the app return an error for *every*
  // request, because `increment()` rejected inside `canActivate`. The wrapper
  // must swallow that first failure and keep rate limiting working (per
  // instance) instead of failing the request.
  describe('runtime degradation when Redis commands fail', () => {
    it('degrades to in-memory counting instead of rejecting', async () => {
      mockRedisInstance.pttl.mockRejectedValue(
        new Error('connect ECONNREFUSED 127.0.0.1:6379'),
      );

      const service = createConfigService('redis://127.0.0.1:6379');
      const options =
        (await service.createThrottlerOptions()) as ObjectThrottlerOptions;
      const storage = options.storage!;

      const result = await storage.increment(
        'degraded-key',
        60_000,
        100,
        10_000,
        'default',
      );

      // The request must not fail; counting continues in memory.
      expect(result.isBlocked).toBe(false);
      expect(result.totalHits).toBe(1);
    });

    it('stays degraded and keeps counting up on the fallback', async () => {
      mockRedisInstance.pttl.mockRejectedValue(new Error('ECONNREFUSED'));

      const service = createConfigService('redis://127.0.0.1:6379');
      const options =
        (await service.createThrottlerOptions()) as ObjectThrottlerOptions;
      const storage = options.storage!;

      const first = await storage.increment(
        'degraded-same-key',
        60_000,
        2,
        10_000,
        'default',
      );
      const second = await storage.increment(
        'degraded-same-key',
        60_000,
        2,
        10_000,
        'default',
      );
      // limit is 2 → the third hit in the same window must block, proving the
      // fallback is a real counter and not a "never block" stub.
      const third = await storage.increment(
        'degraded-same-key',
        60_000,
        2,
        10_000,
        'default',
      );

      expect(first.isBlocked).toBe(false);
      expect(second.isBlocked).toBe(false);
      expect(third.isBlocked).toBe(true);
    });

    it('does not retry Redis once degraded', async () => {
      mockRedisInstance.pttl.mockRejectedValue(new Error('ECONNREFUSED'));

      const service = createConfigService('redis://127.0.0.1:6379');
      const options =
        (await service.createThrottlerOptions()) as ObjectThrottlerOptions;
      const storage = options.storage!;

      await storage.increment('k1', 60_000, 100, 10_000, 'default');
      const callsAfterFirst = mockRedisInstance.pttl.mock.calls.length;
      await storage.increment('k2', 60_000, 100, 10_000, 'default');

      // A flapping Redis must not ping-pong between shared and per-instance
      // windows: the switch is one-way for the process lifetime.
      expect(mockRedisInstance.pttl.mock.calls.length).toBe(callsAfterFirst);
    });
  });
});
