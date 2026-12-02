import { MealAnalysisQueue } from './meal-analysis-queue.js';
import type { BullmqQueueFactory } from '../../../../common/queue/queue.factory.js';
import type { QueueFactoryMode } from '../../../../common/queue/worker-role.js';
import type { MealAnalysisPipeline } from '../../application/services/meal-analysis-pipeline.js';
import type { MealAnalysisJob } from '../../application/services/meal-analysis-job.js';

const job: MealAnalysisJob = {
  userId: 'user-1',
  recordId: 'record-1',
  sourceRevision: 3,
};

/** Queue-handle double the adapter stores and enqueues through. */
function buildQueue() {
  return { add: vi.fn().mockResolvedValue({ id: 'job-1' }), close: vi.fn() };
}

function buildFactory(
  queue: ReturnType<typeof buildQueue> | null,
  mode: QueueFactoryMode = 'full',
): BullmqQueueFactory {
  return {
    mode,
    createQueue: () => ({ queue, worker: null }),
  } as unknown as BullmqQueueFactory;
}

function buildPipeline(): vi.Mocked<MealAnalysisPipeline> {
  return {
    analyze: vi.fn().mockResolvedValue('analyzed'),
  } as unknown as vi.Mocked<MealAnalysisPipeline>;
}

describe('MealAnalysisQueue', () => {
  describe('full role', () => {
    it('enqueues without running the pipeline', async () => {
      const queue = buildQueue();
      const pipeline = buildPipeline();
      const adapter = new MealAnalysisQueue(buildFactory(queue), pipeline);

      await adapter.enqueue(job);

      expect(queue.add).toHaveBeenCalledTimes(1);
      expect(pipeline.analyze).not.toHaveBeenCalled();
    });

    it('runs the pipeline inline when no queue is configured', async () => {
      const pipeline = buildPipeline();
      const adapter = new MealAnalysisQueue(buildFactory(null), pipeline);

      await adapter.enqueue(job);

      expect(pipeline.analyze).toHaveBeenCalledWith(job);
    });

    it('falls back to inline when enqueue raises a connection error', async () => {
      const queue = buildQueue();
      queue.add.mockRejectedValue(
        Object.assign(new Error('connect ECONNREFUSED'), {
          code: 'ECONNREFUSED',
        }),
      );
      const pipeline = buildPipeline();
      const adapter = new MealAnalysisQueue(buildFactory(queue), pipeline);

      await adapter.enqueue(job);

      expect(pipeline.analyze).toHaveBeenCalledWith(job);
    });
  });

  /**
   * `api` role: meal analysis calls an LLM, so it must not run on the HTTP
   * event loop. Both "no queue" and "queue disconnected" become a dependency
   * failure rather than a silent inline run.
   */
  describe('api role', () => {
    it('refuses to run inline when no queue is configured', async () => {
      const pipeline = buildPipeline();
      const adapter = new MealAnalysisQueue(
        buildFactory(null, 'api'),
        pipeline,
      );

      await expect(adapter.enqueue(job)).rejects.toMatchObject({
        failure: { code: 'DEPENDENCY_UNAVAILABLE' },
      });
      expect(pipeline.analyze).not.toHaveBeenCalled();
    });

    it('refuses the inline fallback when the queue is unavailable', async () => {
      const queue = buildQueue();
      queue.add.mockRejectedValue(
        Object.assign(new Error('connect ECONNREFUSED'), {
          code: 'ECONNREFUSED',
        }),
      );
      const pipeline = buildPipeline();
      const adapter = new MealAnalysisQueue(
        buildFactory(queue, 'api'),
        pipeline,
      );

      await expect(adapter.enqueue(job)).rejects.toMatchObject({
        failure: { code: 'DEPENDENCY_UNAVAILABLE' },
      });
      expect(pipeline.analyze).not.toHaveBeenCalled();
    });
  });
});
