import { Logger } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Optional } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import type { Queue, Job } from 'bullmq';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import { RuntimeConfigService } from '../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../config/runtime/runtime-config.types.js';
import type { QueueName } from './queue-names.js';
import { BullmqQueueFactory } from './queue.factory.js';
import {
  businessFailureFromRecordedMessage,
  createDomainFailure,
} from '../result/domain-failure.js';
import { DomainFailureException } from '../result/domain-failure.exception.js';
import { now } from '../helpers/format/date-time.utils.js';

/** Default TTL for cached job results (30 minutes). */
export const DEFAULT_RESULT_TTL_MS = 30 * 60 * 1000;

/**
 * How often `enqueueAndWait` re-checks the cached result.
 *
 * 100 ms keeps the added latency invisible next to a render that takes
 * seconds, while staying far below the cost of a Redis round-trip per request.
 */
const DEFAULT_WAIT_POLL_INTERVAL_MS = 100;

/**
 * Shared interface for async job results stored in cache.
 * All queue services produce results that conform to this shape.
 */
export interface AsyncJobResult<T> {
  status: 'completed' | 'failed';
  result?: T;
  error?: string;
}

/**
 * Configuration passed to {@link BaseAsyncQueueService} by subclasses.
 */
export interface QueueConfig<TData, TResult> {
  name: QueueName;
  jobName: string;
  processor: (job: {
    id: string | undefined;
    name: string;
    data: TData;
  }) => Promise<AsyncJobResult<TResult>>;
}

/**
 * Abstract base class for BullMQ-backed async queue services.
 *
 * Encapsulates the common patterns shared by all 6 async queue services:
 * - Queue creation and lifecycle
 * - `isConfigured` getter
 * - `resultKey` generation
 * - Result caching with TTL
 * - `getStatus` polling (cache → job state)
 * - `processJob` try-catch-cache wrapper
 *
 * Subclasses only need to:
 * - Provide queue config (name, concurrency)
 * - Implement `executeJob(data)` (the actual business logic)
 * - Implement their own `enqueue` method (parameters vary per service)
 */
export abstract class BaseAsyncQueueService<TData, TResult> {
  protected readonly logger: Logger;
  protected readonly queue: Queue<TData, AsyncJobResult<TResult>> | null;

  constructor(
    private readonly queueName: QueueName,
    factory: BullmqQueueFactory,
    @Inject(CACHE_MANAGER) protected readonly cache: Cache,
    processor: (job: {
      id: string | undefined;
      /**
       * Job name, forwarded from the worker. Exposed because a queue can carry
       * more than one job shape (ADR-0025 fan-out jobs share a queue with the
       * module's own jobs), and the processor is the only place that can tell
       * them apart.
       */
      name: string;
      data: TData;
    }) => Promise<AsyncJobResult<TResult>>,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {
    this.logger = new Logger(this.constructor.name);
    const handle = factory.createQueue<TData, AsyncJobResult<TResult>>({
      name: queueName,
      runtimeKey: queueName,
      processor,
    });
    this.queue = handle.queue;
  }

  get isConfigured(): boolean {
    return this.queue != null;
  }

  protected resultKey(jobId: string): string {
    return `async-job:${this.queueName}:${jobId}`;
  }

  /**
   * Store a job result in cache.
   */
  protected async storeResult(
    jobId: string,
    result: AsyncJobResult<TResult>,
    ttlMs?: number,
  ): Promise<void> {
    // TTL 在写入时解析：已缓存的结果保留写入时的寿命，新结果按当前快照存。
    const ttl = ttlMs ?? this.resultTtlMs();
    await this.cache.set(this.resultKey(jobId), result, ttl);
    this.logger.debug(`Cache set: job result (jobId=${jobId})`);
  }

  /** Async-job result TTL from the snapshot, falling back to the code default. */
  private resultTtlMs(): number {
    const value =
      this.runtimeConfig?.getSnapshot().values[
        EnvKey.ASYNC_JOB_RESULT_CACHE_TTL_MS
      ];
    return typeof value === 'number' ? value : DEFAULT_RESULT_TTL_MS;
  }

  /**
   * Poll job status. Checks cache first, then falls back to BullMQ job state.
   *
   * @param jobId   The job ID to poll.
   * @param userId  Optional. If provided, the job's `userId` field is checked
   *                for ownership before returning results (IDOR protection).
   */
  protected async pollStatus(
    jobId: string,
    userId?: string,
  ): Promise<{
    status: 'pending' | 'completed' | 'failed';
    result?: TResult;
    error?: string;
  } | null> {
    // Fast path: check cache for completed/failed result
    const cached = await this.cache.get<AsyncJobResult<TResult>>(
      this.resultKey(jobId),
    );
    if (cached != null) {
      if (userId != null) {
        // Verify ownership via job data before returning cached result
        if (!this.queue) {
          return null;
        }
        const job = (await this.queue.getJob(jobId)) as Job<
          TData,
          AsyncJobResult<TResult>
        > | null;
        if (job == null) {
          return null;
        }
        if ((job.data as { userId?: string }).userId !== userId) {
          this.logger.debug(
            `pollStatus: job ${jobId} exists but userId mismatch`,
          );
          return null;
        }
      }
      return {
        status: cached.status,
        ...(cached.result != null ? { result: cached.result } : {}),
        ...(cached.error != null ? { error: cached.error } : {}),
      };
    }

    // Slow path: check BullMQ job state
    if (!this.queue) {
      return null;
    }

    const job = (await this.queue.getJob(jobId)) as Job<
      TData,
      AsyncJobResult<TResult>
    > | null;
    if (job == null) {
      return null;
    }

    // Ownership check for jobs that carry a userId
    if (userId != null && (job.data as { userId?: string }).userId !== userId) {
      this.logger.debug(`pollStatus: job ${jobId} exists but userId mismatch`);
      return null;
    }

    const state = await job.getState();
    if (state === 'completed') {
      const result = job.returnvalue;
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- returnvalue may be undefined at runtime
      if (result != null) {
        return {
          status: result.status,
          ...(result.result != null ? { result: result.result } : {}),
          ...(result.error != null ? { error: result.error } : {}),
        };
      }
      return { status: 'completed' };
    }

    if (state === 'failed') {
      return {
        status: 'failed',
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- failedReason may be undefined at runtime
        error: job.failedReason ?? 'Unknown error',
      };
    }

    return { status: 'pending' };
  }

  /**
   * Enqueue a job and wait for its result instead of polling.
   *
   * This exists for endpoints that must return the artefact in the HTTP
   * response (a PDF download, not a job id) but must not *produce* it: the
   * rendering is CPU-bound and synchronous, so doing it in the `api` process
   * blocks the event loop for every other request — health probes included.
   *
   * The wait is bounded. A timeout is a caller-visible dependency failure, not
   * a hang: the job keeps running in the worker and its result stays cached,
   * so a retry can still hit the cache.
   *
   * @param enqueue  Adds the job and returns its id (`null` when the client
   *                 declined it). Kept as a callback so each subclass keeps its
   *                 own typed job payload instead of widening it here.
   * @param timeoutMs How long to wait for the worker result.
   * @returns The job result, or `null` when no queue is configured.
   * @throws DomainFailureException(`DEPENDENCY_TIMEOUT`) when the wait exceeds
   *         `timeoutMs`, or `DEPENDENCY_UNAVAILABLE` when the job failed.
   */
  protected async enqueueAndWait(
    enqueue: () => Promise<string | null>,
    timeoutMs: number,
  ): Promise<TResult | null> {
    if (!this.queue) {
      return null;
    }

    const jobId = await enqueue();
    if (jobId == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'dependency',
          code: 'DEPENDENCY_UNAVAILABLE',
          cause: 'queue_enqueue_returned_no_job_id',
        }),
      );
    }

    const deadline = now().getTime() + timeoutMs;
    // Poll the cache rather than `job.waitUntilFinished()`: the worker writes
    // the result before the job settles, and the cached value is also what a
    // retry would read, so both paths agree.
    for (;;) {
      const cached = await this.cache.get<AsyncJobResult<TResult>>(
        this.resultKey(jobId),
      );
      if (cached != null) {
        if (cached.status === 'failed') {
          // A worker that threw DomainFailureException recorded
          // `Domain failure: <CODE>`. Business codes (a missing share, a
          // validation failure) must reach the caller unchanged; folding
          // them into DEPENDENCY_UNAVAILABLE turns a 404 into a 503.
          const preserved =
            cached.error == null
              ? null
              : businessFailureFromRecordedMessage(cached.error);
          if (preserved != null) {
            throw new DomainFailureException(preserved);
          }
          throw new DomainFailureException(
            createDomainFailure({
              kind: 'dependency',
              code: 'DEPENDENCY_UNAVAILABLE',
              cause: 'queue_job_failed',
              ...(cached.error != null ? { detail: cached.error } : {}),
            }),
          );
        }
        // A completed job always stores a result for this base class; the
        // `{status:'completed'}` shape without one only comes from
        // `pollStatus`'s BullMQ fallback.
        if (cached.result != null) {
          return cached.result;
        }
      }

      if (now().getTime() >= deadline) {
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'dependency',
            code: 'DEPENDENCY_TIMEOUT',
            retryable: true,
            cause: 'queue_wait_timeout',
            detail: `job ${jobId} did not finish within ${String(timeoutMs)}ms`,
          }),
        );
      }

      await new Promise<void>((resolve) => {
        setTimeout(resolve, DEFAULT_WAIT_POLL_INTERVAL_MS);
      });
    }
  }

  /**
   * Wrapper around the subclass-provided execution logic.
   * Handles try-catch, result caching, and error logging.
   */
  protected async processJob(
    job: { id: string | undefined; data: TData },
    execute: (data: TData) => Promise<TResult>,
    errorLabel: string,
  ): Promise<AsyncJobResult<TResult>> {
    try {
      const result = await execute(job.data);
      const jobResult: AsyncJobResult<TResult> = {
        status: 'completed',
        result,
      };
      if (job.id != null) {
        await this.storeResult(job.id, jobResult);
      }
      return jobResult;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `${errorLabel}: ${message}`,
        error instanceof Error ? error.stack : undefined,
        {
          queue: this.queueName,
          jobId: job.id,
          errorLabel,
          errorMessage: message,
        },
      );
      const jobResult: AsyncJobResult<TResult> = {
        status: 'failed',
        error: message,
      };
      if (job.id != null) {
        await this.storeResult(job.id, jobResult);
      }
      return jobResult;
    }
  }
}
