/**
 * Shared BullMQ infrastructure — factory, connection helpers, and lifecycle
 * management so that individual queue services don't duplicate Redis connection
 * setup, error handling, and Worker lifecycle boilerplate.
 */
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker } from 'bullmq';
import type { ConnectionOptions, JobsOptions, Telemetry } from 'bullmq';
import { BullMQOtel } from 'bullmq-otel';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import {
  resolveRedisConnection,
  toIoredisOptions,
  type RedisConnection,
} from '../helpers/infra/redis-url.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { QueueRuntimeRegistry } from './queue-runtime.registry.js';
import type { QueueName } from './queue-names.js';

/** Common defaults shared across all BullMQ queues. */
export const DEFAULT_QUEUE_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 1_000 },
  removeOnFail: { age: 7 * 24 * 60 * 60, count: 5_000 },
};

/** Standard retention used for all workers. */
export const DEFAULT_WORKER_RETENTION = {
  removeOnComplete: { age: 24 * 60 * 60, count: 1_000 },
  removeOnFail: { age: 7 * 24 * 60 * 60, count: 5_000 },
} as const;

/** How often queue job counts are sampled into the depth gauges. */
export const QUEUE_METRICS_POLL_INTERVAL_MS = 30_000;

/**
 * Process role in a split deployment (`WORKER_MODE`).
 *
 * The split is about **whether this process consumes**, not whether it holds a
 * queue handle: both `api` and `worker` create the `Queue`, because a processor
 * may enqueue from inside the consuming process (suggestion recompute's
 * `event-trigger` path does exactly that). Only the `Worker` is gated.
 *
 * Definition and readers live in `worker-role.ts` — this module re-exports the
 * type so a caller asking "is this the api role?" has one answer.
 */
export { resolveWorkerMode, type QueueFactoryMode } from './worker-role.js';

// Local binding for this module's own use. The re-export above does not create
// one, and importing the same names twice via `import ... from` plus
// `export ... from` is legal precisely because only the import binds a name.
import { resolveWorkerMode, type QueueFactoryMode } from './worker-role.js';

export interface QueueCreateOptions<TData, TResult> {
  name: string;
  /**
   * Queue the worker's concurrency knob belongs to. Required so that publishing
   * a concurrency value always lands on the worker it was meant for.
   */
  runtimeKey: QueueName;
  defaultJobOptions?: JobsOptions;
  /** Construction-time concurrency; the snapshot value wins when present. */
  workerConcurrency?: number;
  processor: (job: {
    id: string | undefined;
    name: string;
    data: TData;
  }) => Promise<TResult>;
}

interface ManagedQueue {
  queue: Queue;
  /** `null` in `api` mode: this process does not consume. */
  worker: Worker | null;
  name: string;
  runtimeKey: QueueName;
  /** `null` when no job-count poll was started (worker mode). */
  metricsInterval: ReturnType<typeof setInterval> | null;
}

/**
 * Centralised BullMQ factory.
 *
 * - Reads `REDIS_URL` once and reuses connection options.
 * - Creates Queue + Worker pairs with unified error handling.
 * - Polls job counts into the queue depth gauges on a fixed interval.
 * - Tracks all created workers/queues for graceful shutdown.
 * - Returns `null` queue/worker when Redis is not configured, so callers
 *   can fall back to inline processing.
 *
 * ## Process-role gating (`WORKER_MODE`)
 *
 * - `full` (default): queue + worker + polling — the single-process behaviour.
 * - `api`: queue + polling, **no worker**. This process enqueues, never consumes.
 * - `worker`: queue + worker, **no polling**. Queue depth is a global fact and is
 *   read once by the api process; a second poller would just duplicate scrape
 *   work under a different process.
 */
@Injectable()
export class BullmqQueueFactory implements OnModuleDestroy {
  private readonly logger = new Logger(BullmqQueueFactory.name);
  private readonly redisConnection: RedisConnection | null;
  private readonly managed: ManagedQueue[] = [];
  /**
   * Process-wide registry of every Queue instance this factory created, in
   * creation order. The admin queue panel (`/admin/queues`) reads it to build
   * the bull-board board; nothing else consumes it.
   */
  private readonly queues: Queue[] = [];
  /** BullMQ OTel telemetry instance, created once when OTel is enabled. */
  private readonly telemetry: Telemetry<unknown> | undefined;
  /** Process role for this instance (`WORKER_MODE`). */
  readonly mode: QueueFactoryMode;

  constructor(
    private readonly configService: ConfigService,
    private readonly metricsService: MetricsService,
    private readonly runtimeRegistry: QueueRuntimeRegistry,
  ) {
    this.mode = resolveWorkerMode(
      this.configService.get<string>(EnvKey.WORKER_MODE),
    );
    const url = this.configService.get<string>(EnvKey.REDIS_URL);
    const skipRedis =
      this.configService.get<string>(EnvKey.OPENAPI_EXPORT_SKIP_REDIS) ===
      'true';
    this.redisConnection = skipRedis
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

    // Conditionally activate BullMQ OTel telemetry when OTEL_ENABLED=true.
    // The telemetry instance creates spans for Queue.add (producer) and
    // Worker process (consumer) so that async job logs carry trace_id.
    // When OTel SDK is not started, the tracer is a no-op — so we guard here
    // to avoid unnecessary overhead.
    const otelEnabled =
      this.configService.get<string>(EnvKey.OTEL_ENABLED) === 'true';
    this.telemetry = otelEnabled
      ? new BullMQOtel({ tracerName: 'lucent' })
      : undefined;
  }

  /** Returns the telemetry option object, or an empty object when OTel is disabled. */
  private get telemetryOptions(): { telemetry: Telemetry<unknown> } | object {
    return this.telemetry ? { telemetry: this.telemetry } : {};
  }

  get isAvailable(): boolean {
    return this.redisConnection != null;
  }

  /** Whether this process consumes queues (`Worker` creation is gated on it). */
  get consumes(): boolean {
    return this.mode !== 'api';
  }

  /**
   * Every Queue instance created so far, as a copy. Empty when `REDIS_URL` is
   * not configured (queues are disabled and fall back to inline processing).
   */
  getQueues(): readonly Queue[] {
    return [...this.queues];
  }

  createQueue<TData = unknown, TResult = void>(
    options: QueueCreateOptions<TData, TResult>,
  ): {
    queue: Queue<TData, TResult> | null;
    worker: Worker<TData, TResult> | null;
  } {
    if (!this.redisConnection) {
      this.logger.log(
        `Queue "${options.name}" disabled; REDIS_URL not configured`,
      );
      return { queue: null, worker: null };
    }

    const queueConnection = this.createConnection({ maxRetriesPerRequest: 1 });

    const queue = new Queue<TData, TResult>(options.name, {
      connection: queueConnection,
      defaultJobOptions: options.defaultJobOptions ?? DEFAULT_QUEUE_OPTIONS,
      ...this.telemetryOptions,
    });
    queue.on('error', (error) => {
      this.logger.error(
        { stack: error.stack },
        `Queue "${options.name}" error: ${error.message}`,
      );
    });

    // `api` mode: publish only. The queue handle above is still what callers
    // (and the admin panel) need; the consuming half is simply absent.
    const worker =
      this.mode === 'api'
        ? null
        : this.createWorker(
            options,
            // Worker connections must keep `maxRetriesPerRequest: null`
            // (BullMQ's persistent-connection requirement): during a Sentinel
            // failover the worker has to wait for the new primary instead of
            // failing every in-flight job. Created only when a worker exists —
            // in `api` mode an orphaned connection would retry forever.
            this.createConnection({
              maxRetriesPerRequest: null,
              // Blocking worker commands (BRPOPLPUSH / BZPOPMIN / XREAD …)
              // legitimately sit idle until a job arrives. ioredis'
              // commandTimeout is only for request/response commands; keeping
              // it here rejects every blocking call and floods worker errors.
              commandTimeout: undefined,
            }),
          );

    this.managed.push({
      queue,
      worker,
      name: options.name,
      runtimeKey: options.runtimeKey,
      // Queue depth is a global fact; one poller (the api process) reads it.
      // In `full` mode the same process both consumes and polls, as before.
      metricsInterval:
        this.mode === 'worker'
          ? null
          : this.startMetricsPolling(queue, options.name),
    });
    this.queues.push(queue);
    this.logger.log(
      `Queue enabled: ${options.name} (${worker ? 'consuming' : 'publish-only'})`,
    );

    return { queue, worker };
  }

  /**
   * Builds the consuming half. Split out of `createQueue` so the `api` branch
   * has a single, explicit alternative instead of a partially-wired worker.
   *
   * The worker connection is created here rather than in `createQueue` on
   * purpose: in `api` mode nothing would own it, and an orphaned ioredis
   * connection keeps reconnecting forever (`maxRetriesPerRequest: null`), which
   * shows up as a silent reconnect loop in the api process's logs.
   */
  private createWorker<TData, TResult>(
    options: QueueCreateOptions<TData, TResult>,
    workerConnection: ConnectionOptions,
  ): Worker<TData, TResult> {
    const worker = new Worker<TData, TResult>(
      options.name,
      async (job) => {
        return options.processor({
          id: job.id ?? undefined,
          name: job.name,
          data: job.data,
        });
      },
      {
        connection: workerConnection,
        concurrency: this.runtimeRegistry.readConcurrency(
          options.runtimeKey,
          options.workerConcurrency ?? 1,
        ),
        ...this.telemetryOptions,
        ...DEFAULT_WORKER_RETENTION,
      },
    );
    worker.on('completed', () => {
      this.metricsService.recordBullmqJob(options.name, 'completed');
    });
    worker.on('failed', (job, error) => {
      this.metricsService.recordBullmqJob(options.name, 'failed');
      this.logger.error(
        {
          queue: options.name,
          jobId: job?.id,
          attemptsMade: job?.attemptsMade,
          failedReason: error.message,
          stack: error.stack,
        },
        `Job in "${options.name}" failed: id=${job?.id ?? 'unknown'}, ${error.message}`,
      );
    });
    worker.on('error', (error) => {
      this.logger.error(
        { stack: error.stack },
        `Worker "${options.name}" error: ${error.message}`,
      );
    });

    this.runtimeRegistry.register(options.runtimeKey, worker);
    return worker;
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(
      this.managed.map(async (m) => {
        if (m.metricsInterval != null) {
          clearInterval(m.metricsInterval);
        }
        // Only registered when a worker was actually created.
        if (m.worker == null) {
          await m.queue.close();
          return;
        }
        this.runtimeRegistry.unregister(m.runtimeKey);
        // 强制关闭 worker:不等待当前 job 完成/重试,否则一个卡在 backoff
        // 重试循环的 job 会无限阻塞优雅停机(app.close 挂起,CI 里 reports
        // 套件 afterAll 实测卡 120s+)。停机语义 = 尽快释放连接。
        await m.worker.close(true);
        await m.queue.close();
      }),
    );
  }

  /**
   * Samples `queue.getJobCounts()` on a fixed interval and feeds the
   * active/waiting depth gauges. The MetricsService setters are no-ops when
   * metrics are disabled, so polling stays wired unconditionally.
   */
  private startMetricsPolling(
    queue: Queue,
    name: string,
  ): ReturnType<typeof setInterval> {
    const interval = setInterval(() => {
      void this.pollJobCounts(queue, name);
    }, QUEUE_METRICS_POLL_INTERVAL_MS);
    interval.unref();
    return interval;
  }

  private async pollJobCounts(queue: Queue, name: string): Promise<void> {
    try {
      const counts = await queue.getJobCounts('active', 'waiting');
      this.metricsService.setBullmqActiveJobs(name, counts['active'] ?? 0);
      this.metricsService.setBullmqWaitingJobs(name, counts['waiting'] ?? 0);
    } catch (error) {
      this.logger.warn(
        `Failed to poll job counts for queue "${name}": ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private createConnection(retryOptions: {
    maxRetriesPerRequest: number | null;
    /** `undefined` disables ioredis commandTimeout for BullMQ blocking workers. */
    commandTimeout?: number | undefined;
  }): ConnectionOptions {
    if (this.redisConnection == null) {
      throw new Error('Redis is not configured');
    }
    return toIoredisOptions(this.redisConnection, retryOptions);
  }
}
