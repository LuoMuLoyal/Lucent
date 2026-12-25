import type { ConfigService } from '@nestjs/config';
import {
  BullmqQueueFactory,
  DEFAULT_QUEUE_OPTIONS,
  DEFAULT_WORKER_RETENTION,
  QUEUE_METRICS_POLL_INTERVAL_MS,
  resolveWorkerMode,
} from './queue.factory.js';
import type { MetricsService } from '../metrics/metrics.service.js';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import type { RuntimeConfigPort } from '../../config/runtime/runtime-config.types.js';
import { REDIS_COMMAND_TIMEOUT_MS } from '../helpers/infra/redis-url.js';
import { QueueRuntimeRegistry } from './queue-runtime.registry.js';
import { QUEUE_NAMES } from './queue-names.js';
describe('BullmqQueueFactory', () => {
  let configService: vi.Mocked<ConfigService>;
  let metricsService: vi.Mocked<MetricsService>;

  beforeEach(() => {
    configService = {
      get: vi.fn(),
    } as unknown as vi.Mocked<ConfigService>;
    // OTEL_ENABLED defaults to 'false' so telemetry is not activated in tests.
    configService.get.mockImplementation((key: string) =>
      key === 'OTEL_ENABLED' ? 'false' : undefined,
    );

    metricsService = {
      recordBullmqJob: vi.fn(),
      setBullmqActiveJobs: vi.fn(),
      setBullmqWaitingJobs: vi.fn(),
    } as unknown as vi.Mocked<MetricsService>;
  });

  describe('isAvailable', () => {
    it('returns false when REDIS_URL is not set', () => {
      configService.get.mockReturnValue(undefined);
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        new QueueRuntimeRegistry(),
      );
      expect(factory.isAvailable).toBe(false);
    });

    it('returns false when REDIS_URL is empty string', () => {
      configService.get.mockReturnValue('  ');
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        new QueueRuntimeRegistry(),
      );
      expect(factory.isAvailable).toBe(false);
    });

    it('returns true when REDIS_URL is set', () => {
      configService.get.mockImplementation((key: string) =>
        key === 'REDIS_URL' ? 'redis://127.0.0.1:6379' : undefined,
      );
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        new QueueRuntimeRegistry(),
      );
      expect(factory.isAvailable).toBe(true);
    });
  });

  describe('createQueue', () => {
    it('returns null queue and worker when Redis is not configured', () => {
      configService.get.mockReturnValue(undefined);
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        new QueueRuntimeRegistry(),
      );

      const result = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });

      expect(result.queue).toBeNull();
      expect(result.worker).toBeNull();
    });

    it('creates queue and worker when Redis is configured', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'REDIS_URL' ? 'redis://127.0.0.1:6379' : undefined,
      );
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        new QueueRuntimeRegistry(),
      );

      const result = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });

      expect(result.queue).not.toBeNull();
      expect(result.worker).not.toBeNull();
      expect(result.queue?.name).toBe('test-queue');
      const queue = result.queue as unknown as {
        opts: {
          connection: {
            maxRetriesPerRequest: number | null;
            commandTimeout?: number;
          };
        };
      };
      const worker = result.worker as unknown as {
        opts: {
          connection: {
            maxRetriesPerRequest: number | null;
            commandTimeout?: number;
          };
        };
      };
      // Producer connections stay on the request/response timeout; workers
      // block on Redis and must not inherit that 3s commandTimeout.
      expect(queue.opts.connection.maxRetriesPerRequest).toBe(1);
      expect(queue.opts.connection.commandTimeout).toBe(
        REDIS_COMMAND_TIMEOUT_MS,
      );
      expect(worker.opts.connection.maxRetriesPerRequest).toBeNull();
      expect(worker.opts.connection.commandTimeout).toBeUndefined();

      await factory.onModuleDestroy();
    });

    it('prefers the snapshot concurrency over the construction-time option', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'REDIS_URL' ? 'redis://127.0.0.1:6379' : undefined,
      );
      const runtime: RuntimeConfigPort = {
        getSnapshot: () => ({
          values: { [EnvKey.QUEUE_CRON_CONCURRENCY]: 4 } as never,
          version: 'test#1',
          source: 'remote',
          revision: 'test',
          seq: 1,
        }),
        getVersion: () => 'test#1',
        applyDocument: () => ({ ok: true, version: 'test#1', changed: [] }),
        subscribe: () => () => undefined,
      };
      const registry = new QueueRuntimeRegistry(runtime);
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        registry,
      );

      const { worker } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        workerConcurrency: 5,
        processor: vi.fn(),
      });

      expect(worker?.concurrency).toBe(4);

      await factory.onModuleDestroy();
    });
  });

  describe('onModuleDestroy', () => {
    it('closes all managed queues and workers', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'REDIS_URL' ? 'redis://127.0.0.1:6379' : undefined,
      );
      const registry = new QueueRuntimeRegistry();
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        registry,
      );

      const { queue, worker } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });

      const queueCloseSpy = vi.spyOn(queue!, 'close').mockResolvedValue();
      const workerCloseSpy = vi.spyOn(worker!, 'close').mockResolvedValue();

      await factory.onModuleDestroy();

      expect(workerCloseSpy).toHaveBeenCalled();
      expect(queueCloseSpy).toHaveBeenCalled();
    });
  });

  describe('metrics polling', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('writes active/waiting job counts to the gauges on each interval', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'REDIS_URL' ? 'redis://127.0.0.1:6379' : undefined,
      );
      const registry = new QueueRuntimeRegistry();
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        registry,
      );

      const { queue, worker } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });
      const getJobCountsSpy = vi
        .spyOn(queue!, 'getJobCounts')
        .mockResolvedValue({ active: 3, waiting: 7 });

      await vi.advanceTimersByTimeAsync(QUEUE_METRICS_POLL_INTERVAL_MS);

      expect(getJobCountsSpy).toHaveBeenCalledWith('active', 'waiting');
      expect(metricsService.setBullmqActiveJobs).toHaveBeenCalledWith(
        'test-queue',
        3,
      );
      expect(metricsService.setBullmqWaitingJobs).toHaveBeenCalledWith(
        'test-queue',
        7,
      );

      vi.spyOn(queue!, 'close').mockResolvedValue();
      vi.spyOn(worker!, 'close').mockResolvedValue();
      await factory.onModuleDestroy();
    });

    it('stops polling after onModuleDestroy', async () => {
      configService.get.mockImplementation((key: string) =>
        key === 'REDIS_URL' ? 'redis://127.0.0.1:6379' : undefined,
      );
      const registry = new QueueRuntimeRegistry();
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        registry,
      );

      const { queue, worker } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });
      const getJobCountsSpy = vi
        .spyOn(queue!, 'getJobCounts')
        .mockResolvedValue({ active: 0, waiting: 0 });
      vi.spyOn(queue!, 'close').mockResolvedValue();
      vi.spyOn(worker!, 'close').mockResolvedValue();

      await factory.onModuleDestroy();
      await vi.advanceTimersByTimeAsync(QUEUE_METRICS_POLL_INTERVAL_MS * 2);

      expect(getJobCountsSpy).not.toHaveBeenCalled();
    });
  });

  describe('resolveWorkerMode', () => {
    it('returns full for undefined and empty values', () => {
      expect(resolveWorkerMode(undefined)).toBe('full');
      expect(resolveWorkerMode('')).toBe('full');
      expect(resolveWorkerMode('   ')).toBe('full');
    });

    it('returns the explicit roles', () => {
      expect(resolveWorkerMode('api')).toBe('api');
      expect(resolveWorkerMode('worker')).toBe('worker');
    });

    it('normalises case and surrounding whitespace', () => {
      expect(resolveWorkerMode(' API ')).toBe('api');
      expect(resolveWorkerMode('Worker')).toBe('worker');
    });

    it('falls back to full for an unknown value', () => {
      // The env schema rejects these at startup; this is the read-path safety
      // net for callers that read `process.env` before validation runs.
      expect(resolveWorkerMode('woker')).toBe('full');
    });
  });

  describe('process-role gating (WORKER_MODE)', () => {
    /** Builds a factory with `WORKER_MODE` and a configured Redis URL. */
    function buildFactory(mode: string | undefined): BullmqQueueFactory {
      configService.get.mockImplementation((key: string) => {
        if (key === 'REDIS_URL') return 'redis://127.0.0.1:6379';
        if (key === 'WORKER_MODE') return mode;
        return undefined;
      });
      return new BullmqQueueFactory(
        configService,
        metricsService,
        new QueueRuntimeRegistry(),
      );
    }

    it('defaults to full mode when WORKER_MODE is unset', () => {
      const factory = buildFactory(undefined);

      expect(factory.mode).toBe('full');
      expect(factory.consumes).toBe(true);

      return factory.onModuleDestroy();
    });

    it('api mode creates the queue but never the worker', async () => {
      const factory = buildFactory('api');

      const { queue, worker } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });

      // The queue handle must survive: this process still enqueues, and its
      // pollStatus paths read job state through it.
      expect(queue).not.toBeNull();
      expect(worker).toBeNull();
      expect(factory.consumes).toBe(false);

      vi.spyOn(queue!, 'close').mockResolvedValue();
      await factory.onModuleDestroy();
    });

    it('api mode still polls queue depth', async () => {
      vi.useFakeTimers();
      const factory = buildFactory('api');
      const { queue } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });
      const getJobCountsSpy = vi
        .spyOn(queue!, 'getJobCounts')
        .mockResolvedValue({ active: 1, waiting: 2 });

      await vi.advanceTimersByTimeAsync(QUEUE_METRICS_POLL_INTERVAL_MS);

      expect(getJobCountsSpy).toHaveBeenCalledWith('active', 'waiting');
      expect(metricsService.setBullmqWaitingJobs).toHaveBeenCalledWith(
        'test-queue',
        2,
      );

      vi.spyOn(queue!, 'close').mockResolvedValue();
      await factory.onModuleDestroy();
      vi.useRealTimers();
    });

    it('worker mode creates both halves but does not poll depth', async () => {
      vi.useFakeTimers();
      const factory = buildFactory('worker');

      const { queue, worker } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });

      expect(queue).not.toBeNull();
      expect(worker).not.toBeNull();
      expect(factory.consumes).toBe(true);

      const getJobCountsSpy = vi
        .spyOn(queue!, 'getJobCounts')
        .mockResolvedValue({ active: 0, waiting: 0 });
      vi.spyOn(worker!, 'close').mockResolvedValue();
      vi.spyOn(queue!, 'close').mockResolvedValue();

      await vi.advanceTimersByTimeAsync(QUEUE_METRICS_POLL_INTERVAL_MS * 2);

      // Queue depth is global; the api process is the single reader.
      expect(getJobCountsSpy).not.toHaveBeenCalled();

      await factory.onModuleDestroy();
      vi.useRealTimers();
    });

    it('worker mode registers the worker for runtime concurrency tuning', async () => {
      const registry = new QueueRuntimeRegistry();
      const registerSpy = vi.spyOn(registry, 'register');
      configService.get.mockImplementation((key: string) => {
        if (key === 'REDIS_URL') return 'redis://127.0.0.1:6379';
        if (key === 'WORKER_MODE') return 'worker';
        return undefined;
      });
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        registry,
      );

      const { queue, worker } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });

      expect(registerSpy).toHaveBeenCalledWith(QUEUE_NAMES.cron, worker);

      vi.spyOn(worker!, 'close').mockResolvedValue();
      vi.spyOn(queue!, 'close').mockResolvedValue();
      await factory.onModuleDestroy();
    });

    it('api mode never registers a worker for concurrency tuning', async () => {
      const registry = new QueueRuntimeRegistry();
      const registerSpy = vi.spyOn(registry, 'register');
      configService.get.mockImplementation((key: string) => {
        if (key === 'REDIS_URL') return 'redis://127.0.0.1:6379';
        if (key === 'WORKER_MODE') return 'api';
        return undefined;
      });
      const factory = new BullmqQueueFactory(
        configService,
        metricsService,
        registry,
      );

      const { queue } = factory.createQueue({
        name: 'test-queue',
        runtimeKey: QUEUE_NAMES.cron,
        processor: vi.fn(),
      });

      expect(registerSpy).not.toHaveBeenCalled();

      vi.spyOn(queue!, 'close').mockResolvedValue();
      await factory.onModuleDestroy();
    });
  });

  describe('constants', () => {
    it('DEFAULT_QUEUE_OPTIONS has correct attempts', () => {
      expect(DEFAULT_QUEUE_OPTIONS.attempts).toBe(3);
    });

    it('DEFAULT_QUEUE_OPTIONS has exponential backoff', () => {
      expect(DEFAULT_QUEUE_OPTIONS.backoff).toEqual({
        type: 'exponential',
        delay: 5_000,
      });
    });

    it('DEFAULT_WORKER_RETENTION has removeOnComplete', () => {
      expect(DEFAULT_WORKER_RETENTION.removeOnComplete).toBeDefined();
    });

    it('DEFAULT_WORKER_RETENTION has removeOnFail', () => {
      expect(DEFAULT_WORKER_RETENTION.removeOnFail).toBeDefined();
    });
  });
});
