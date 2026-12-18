import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import {
  resolveRedisConnection,
  toIoredisOptions,
  type RedisConnection,
} from '../helpers/infra/redis-url.js';
import { DomainFailureException } from '../result/domain-failure.exception.js';
import { createDomainFailure } from '../result/domain-failure.js';

/**
 * Lua script for atomic increment-and-expire.
 *
 * - `INCR` atomically increments the counter.
 * - `PEXPIRE` is called only on the first increment (when count == 1) to
 *   set the TTL in milliseconds.
 *
 * This eliminates the race condition where multiple concurrent requests
 * could read the same stale count and all pass the rate-limit check.
 */
const ATOMIC_INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return count
` as const;

/**
 * Global provider that manages a singleton ioredis client for services
 * that need direct access to Redis atomic commands (INCR, EVAL, etc.)
 * not exposed through the `cache-manager` abstraction.
 *
 * When `REDIS_URL` is not configured, `isAvailable` is `false` and callers
 * must fall back to a non-atomic path (e.g. cache-based read-check-write).
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private readonly connection: RedisConnection | null;

  constructor(private readonly configService: ConfigService) {
    const url = this.configService.get<string>(EnvKey.REDIS_URL);
    const skipRedis =
      this.configService.get<string>(EnvKey.OPENAPI_EXPORT_SKIP_REDIS) ===
      'true';
    this.connection = skipRedis
      ? null
      : resolveRedisConnection({
          REDIS_URL: url,
          REDIS_SENTINELS: this.configService.get<string>(
            EnvKey.REDIS_SENTINELS,
          ),
          REDIS_MASTER_NAME: this.configService.get<string>(
            EnvKey.REDIS_MASTER_NAME,
          ),
          REDIS_PASSWORD: this.configService.get<string>(EnvKey.REDIS_PASSWORD),
          REDIS_SENTINEL_PASSWORD: this.configService.get<string>(
            EnvKey.REDIS_SENTINEL_PASSWORD,
          ),
        });
  }

  get isAvailable(): boolean {
    return this.client != null;
  }

  async onModuleInit(): Promise<void> {
    if (this.connection == null) {
      this.logger.log('RedisService disabled; Redis not configured');
      return;
    }
    try {
      const mod = await import('ioredis');
      const RedisCtor = mod.default;
      this.client = new (
        RedisCtor as unknown as new (opts: Record<string, unknown>) => Redis
      )(toIoredisOptions(this.connection));
      this.logger.log('RedisService connected');
    } catch (error) {
      this.logger.error(
        `Failed to connect Redis for RedisService: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.quit().catch((error: unknown) => {
      this.logger.warn(
        `Redis quit failed during shutdown: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    });
  }

  /**
   * Atomically increments a counter and sets the TTL (in milliseconds)
   * on first creation. Returns the count after increment.
   *
   * Uses a Lua script to ensure the INCR + PEXPIRE pair is executed as a
   * single atomic operation — no concurrent request can observe an
   * intermediate state.
   */
  async atomicIncrement(key: string, ttlMs: number): Promise<number> {
    const client = this.requireClient();
    const result = await client.eval(
      ATOMIC_INCREMENT_SCRIPT,
      1,
      key,
      String(ttlMs),
    );
    return Number(result);
  }

  /** Thin ioredis GET — callers must handle missing Redis via `isAvailable`. */
  async get(key: string): Promise<string | null> {
    return this.requireClient().get(key);
  }

  /** Thin ioredis SET with EX seconds. */
  async setex(key: string, ttlSeconds: number, value: string): Promise<void> {
    await this.requireClient().setex(key, ttlSeconds, value);
  }

  /** Thin ioredis DEL. */
  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return this.requireClient().del(...keys);
  }

  /** Thin ioredis SADD. */
  async sadd(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return this.requireClient().sadd(key, ...members);
  }

  /** Thin ioredis SMEMBERS. */
  async smembers(key: string): Promise<string[]> {
    return this.requireClient().smembers(key);
  }

  /** Thin ioredis SREM. */
  async srem(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    return this.requireClient().srem(key, ...members);
  }

  /** Thin ioredis EXPIRE (seconds). */
  async expire(key: string, ttlSeconds: number): Promise<number> {
    return this.requireClient().expire(key, ttlSeconds);
  }

  /** Thin ioredis PUBLISH. */
  async publish(channel: string, message: string): Promise<number> {
    return this.requireClient().publish(channel, message);
  }

  /**
   * Duplicate connection for SUBSCRIBE (ioredis requires a dedicated connection).
   * Caller owns quit().
   */
  duplicateSubscriber(): Promise<Redis> {
    return Promise.resolve(this.requireClient().duplicate());
  }

  private requireClient(): Redis {
    if (this.client == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'dependency',
          code: 'DEPENDENCY_UNAVAILABLE',
          retryable: true,
        }),
      );
    }
    return this.client;
  }
}
