import { BullmqExportQueue } from './export-queue.js';
import type { ProcessExport } from '../../application/use_cases/process-export.js';
import type { BullmqQueueFactory } from '../../../../common/queue/queue.factory.js';
import type { QueueFactoryMode } from '../../../../common/queue/worker-role.js';

function buildFactory(
  queueAvailable: boolean,
  mode: QueueFactoryMode = 'full',
): {
  factory: BullmqQueueFactory;
  mockQueue: { add: vi.Mock; close: vi.Mock } | null;
} {
  if (!queueAvailable) {
    return {
      factory: {
        isAvailable: false,
        mode,
        createQueue: () => ({ queue: null, worker: null }),
      } as unknown as BullmqQueueFactory,
      mockQueue: null,
    };
  }

  const mockQueue = { add: vi.fn(), close: vi.fn() };
  const mockWorker = { on: vi.fn(), close: vi.fn() };
  return {
    factory: {
      isAvailable: true,
      mode,
      createQueue: () => ({ queue: mockQueue, worker: mockWorker }),
    } as unknown as BullmqQueueFactory,
    mockQueue,
  };
}

describe('BullmqExportQueue', () => {
  it('is not configured when REDIS_URL is missing', () => {
    const { factory } = buildFactory(false);
    const processor = {
      process: vi.fn(),
    } as unknown as ProcessExport;
    const service = new BullmqExportQueue(factory, processor);

    expect(service.isConfigured).toBe(false);
  });

  it('is configured when the factory has Redis available', () => {
    const { factory } = buildFactory(true);
    const processor = {
      process: vi.fn(),
    } as unknown as ProcessExport;
    const service = new BullmqExportQueue(factory, processor);

    expect(service.isConfigured).toBe(true);
  });

  it('enqueues a job with retry options', async () => {
    const { factory, mockQueue } = buildFactory(true);
    const processor = {
      process: vi.fn(),
    } as unknown as ProcessExport;
    const service = new BullmqExportQueue(factory, processor);

    await service.enqueue({
      exportRequestId: 'export-1',
      userId: 'user-1',
      language: 'zh-CN',
    });

    expect(mockQueue!.add).toHaveBeenCalledWith(
      'export',
      { exportRequestId: 'export-1', userId: 'user-1', language: 'zh-CN' },
      expect.objectContaining({
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      }),
    );
  });

  it('throws when enqueue is called before the queue is configured', async () => {
    const { factory } = buildFactory(false);
    const processor = {
      process: vi.fn(),
    } as unknown as ProcessExport;
    const service = new BullmqExportQueue(factory, processor);

    // No outbound `detail`: an explicit sentence would override the registry's
    // bilingual copy. The direction lives in `cause` (logs only).
    await expect(
      service.enqueue({
        exportRequestId: 'export-1',
        userId: 'user-1',
        language: 'zh-CN',
      }),
    ).rejects.toMatchObject({
      failure: {
        code: 'DEPENDENCY_UNAVAILABLE',
        cause: 'export_queue_not_configured',
      },
    });

    const failure = await service
      .enqueue({
        exportRequestId: 'export-1',
        userId: 'user-1',
        language: 'zh-CN',
      })
      .then(
        () => null,
        (error: unknown) =>
          (error as { failure?: { detail?: string } }).failure,
      );
    expect(failure?.detail).toBeUndefined();
  });

  describe('canRunInline', () => {
    it('allows inline execution in the full role', () => {
      const { factory } = buildFactory(true, 'full');
      const service = new BullmqExportQueue(factory, {
        process: vi.fn(),
      } as unknown as ProcessExport);

      expect(service.canRunInline).toBe(true);
    });

    it('forbids inline execution in the api role', () => {
      // The api role enqueues and nothing else: an export build is a PDF
      // pipeline, i.e. the work the split moved off the HTTP event loop.
      const { factory } = buildFactory(true, 'api');
      const service = new BullmqExportQueue(factory, {
        process: vi.fn(),
      } as unknown as ProcessExport);

      expect(service.canRunInline).toBe(false);
    });
  });
});
