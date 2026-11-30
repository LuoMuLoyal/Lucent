import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type ThrottlerOptionsFactory,
  type ThrottlerModuleOptions,
  type ThrottlerStorage as IThrottlerStorage,
  ThrottlerStorageService,
} from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import {
  resolveRedisConnection,
  toIoredisOptions,
} from '../../common/helpers/infra/redis-url.js';
import { EnvKey } from '../env/env-keys.enum.js';

const logger = new Logger('ThrottlerConfig');

interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/**
 * Redis-backed implementation of `ThrottlerStorage` using INCR + PEXPIRE.
 *
 * Each rate-limit key maps to a Redis string counter. On first hit, the key
 * is created and given a TTL equal to the throttle window. Subsequent hits
 * simply INCR the counter. If the counter exceeds the limit, the record is
 * marked as blocked with a separate block-expiry key.
 */
class RedisThrottlerStorage implements IThrottlerStorage {
  private readonly redis: Redis;

  constructor(redis: Redis) {
    this.redis = redis;
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const redisKey = `throttler:${throttlerName}:${key}`;
    const blockKey = `${redisKey}:blocked`;

    // Check if currently blocked
    const blockTtl = await this.redis.pttl(blockKey);
    if (blockTtl > 0) {
      return {
        totalHits: limit,
        timeToExpire: 0,
        isBlocked: true,
        timeToBlockExpire: blockTtl,
      };
    }

    const totalHits = await this.redis.incr(redisKey);
    if (totalHits === 1) {
      await this.redis.pexpire(redisKey, ttl);
    }

    const timeToExpire = await this.redis.pttl(redisKey);
    const isBlocked = totalHits > limit;

    if (isBlocked) {
      await this.redis.set(blockKey, '1', 'PX', blockDuration);
      await this.redis.del(redisKey);
      return {
        totalHits,
        timeToExpire: 0,
        isBlocked: true,
        timeToBlockExpire: blockDuration,
      };
    }

    return {
      totalHits,
      timeToExpire: timeToExpire > 0 ? timeToExpire : ttl,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
  }
}

/**
 * Wraps a Redis storage so a dependency outage degrades rate limiting instead
 * of failing requests.
 *
 * ## Why this wrapper exists
 *
 * The obvious "catch Redis errors and fall back" placed **at construction**
 * never fires: `new Redis(...)` connects lazily, so an unreachable Redis does
 * not throw there — it throws on the first command. Every `increment()` call
 * would then reject, and because it sits inside the guard's `canActivate`,
 * that rejection surfaces as a **500 on every request** rather than "rate
 * limiting is off". On 2026-11-28 stopping Redis produced exactly this: the
 * app stayed alive but every endpoint failed.
 *
 * So the failure is handled **per command** here: on the first error the
 * wrapper permanently switches to the in-memory storage for the rest of the
 * process, logs once, and increments a counter. Rate limiting stays correct
 * per-instance (each replica counts only its own traffic) which is strictly
 * better than refusing all traffic.
 *
 * The switch is one-way on purpose: a half-broken Redis that flaps would
 * otherwise produce alternating "shared" and "per-instance" windows, which is
 * harder to reason about than "this process stopped trusting Redis".
 */
class ResilientThrottlerStorage implements IThrottlerStorage {
  private readonly logger = new Logger('ThrottlerStorage');
  private degraded = false;

  constructor(
    private readonly primary: IThrottlerStorage,
    private readonly fallback: IThrottlerStorage,
    private readonly onDegrade?: () => void,
  ) {}

  /** True once the primary storage has failed and been bypassed. */
  get isDegraded(): boolean {
    return this.degraded;
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    if (!this.degraded) {
      try {
        return await this.primary.increment(
          key,
          ttl,
          limit,
          blockDuration,
          throttlerName,
        );
      } catch (error) {
        this.degraded = true;
        // Log once, not per request: a Redis outage under load would otherwise
        // emit one warning per in-flight request.
        this.logger.error(
          `Throttler storage failed; falling back to in-memory counting for this process. ` +
            `Rate limits are now per-instance until restart. Cause: ${
              error instanceof Error ? error.message : String(error)
            }`,
        );
        this.onDegrade?.();
      }
    }
    return this.fallback.increment(
      key,
      ttl,
      limit,
      blockDuration,
      throttlerName,
    );
  }
}

/**
 * Set to `true` once any throttler storage in this process degraded.
 *
 * Module-level because the degradation happens inside a guard-adjacent object
 * created during config resolution, while the metric is exported by
 * `MetricsService`. A gauge reader (`onScrape`) would be the alternative, but
 * this flag is read cheaply on the `/metrics` path and survives the fact that
 * the storage object is created before the registry.
 */
let throttlerStorageDegraded = false;

/** True when this process fell back to per-instance rate-limit counting. */
export function isThrottlerStorageDegraded(): boolean {
  return throttlerStorageDegraded;
}

/**
 * Builds throttler options from `ConfigService`. When `REDIS_URL` is set,
 * creates a Redis-backed `ThrottlerStorage` for multi-instance deployments;
 * falls back to default in-memory storage otherwise.
 *
 * Module-level so `ThrottlerModule.forRootAsync({ useFactory, inject })` and
 * the {@link ThrottlerConfigService} (used by direct callers/tests) share the
 * exact same resolution logic.
 */
export async function buildThrottlerOptions(
  configService: ConfigService,
): Promise<ThrottlerModuleOptions> {
  const redisUrl = configService.get<string>(EnvKey.REDIS_URL);

  // Baseline from env; the runtime-config snapshot overrides these per
  // request via RuntimeThrottlerGuard. Literals are fallbacks for callers
  // that build options before env validation applied defaults.
  const options: ThrottlerModuleOptions = {
    throttlers: [
      {
        ttl: Number(
          configService.get<string>(EnvKey.THROTTLE_TTL_MS) ?? 60_000,
        ),
        limit: Number(configService.get<string>(EnvKey.THROTTLE_LIMIT) ?? 100),
      },
    ],
  };

  if (
    (redisUrl || configService.get<string>(EnvKey.REDIS_SENTINELS)?.trim()) &&
    configService.get<string>(EnvKey.OPENAPI_EXPORT_SKIP_REDIS) !== 'true'
  ) {
    try {
      const connection = resolveRedisConnection({
        REDIS_URL: redisUrl,
        REDIS_SENTINELS: configService.get<string>(EnvKey.REDIS_SENTINELS),
        REDIS_MASTER_NAME: configService.get<string>(EnvKey.REDIS_MASTER_NAME),
        REDIS_PASSWORD: configService.get<string>(EnvKey.REDIS_PASSWORD),
        REDIS_SENTINEL_PASSWORD: configService.get<string>(
          EnvKey.REDIS_SENTINEL_PASSWORD,
        ),
      });
      if (connection != null) {
        const mod = await import('ioredis');
        const RedisCtor = mod.default;
        const clientOptions = toIoredisOptions(connection, {
          // 限流计数是「读改写」的轻量命令，失败要快速可见，不要无限重试。
          maxRetriesPerRequest: 1,
        });
        // The construction-time try/catch below cannot see an unreachable
        // Redis (ioredis connects lazily), so resilience lives in the wrapper:
        // a failing command degrades to in-memory counting instead of
        // rejecting the guard and 500-ing every request.
        options['storage'] = new ResilientThrottlerStorage(
          new RedisThrottlerStorage(
            new (
              RedisCtor as unknown as new (
                opts: Record<string, unknown>,
              ) => Redis
            )(clientOptions),
          ),
          new ThrottlerStorageService(),
          () => {
            throttlerStorageDegraded = true;
          },
        );
      }
    } catch (error) {
      logger.warn(
        `Failed to connect Redis for throttler storage — falling back to in-memory storage: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return options;
}

@Injectable()
export class ThrottlerConfigService implements ThrottlerOptionsFactory {
  constructor(private readonly configService: ConfigService) {}

  createThrottlerOptions(): Promise<ThrottlerModuleOptions> {
    return buildThrottlerOptions(this.configService);
  }
}
