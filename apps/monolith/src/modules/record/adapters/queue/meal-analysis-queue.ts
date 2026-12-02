/**
 * 餐食分析队列消费者（入站适配器）。
 *
 * ## 为什么 processor 与出站端口是同一个类
 *
 * processor 是**交付层**的东西：它把队列载荷翻译成应用层作业交给
 * `MealAnalysisPipeline`。端口 `MealAnalysisJobs`（出站）也由它实现——入队与消费
 * 共用同一个队列句柄，拆成两个类只会让「同一队列的两个句柄」需要额外的注入配置。
 *
 * ## 三条容错约定
 *
 * - 未配置队列（本地/测试）时同步执行：队列是性能优化，不是业务前置条件。
 * - 队列已配置但**本进程是 `api` 角色**：不回退。餐食分析要调 LLM，把它放回 HTTP
 *   进程正是进程分离要消除的故障（见 `worker-role.ts`）。
 * - `full` 模式下入队失败（Redis 断连）时同步执行，避免请求直接 500。
 */
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  BullmqQueueFactory,
  type QueueFactoryMode,
} from '../../../../common/queue/queue.factory.js';
import {
  MEAL_ANALYSIS_JOB_NAME,
  MEAL_ANALYSIS_QUEUE_NAME,
} from '../../constants/meal-analysis.constants.js';
import {
  createDomainFailure,
  DomainFailureException,
} from '../../../../common/result/index.js';
import { MealAnalysisJobs } from '../../application/ports/meal-analysis-jobs.js';
import type { MealAnalysisJob } from '../../application/services/meal-analysis-job.js';
import { MealAnalysisPipeline } from '../../application/services/meal-analysis-pipeline.js';

@Injectable()
export class MealAnalysisQueue extends MealAnalysisJobs {
  private readonly logger = new Logger(MealAnalysisQueue.name);
  private readonly queue: Queue<MealAnalysisJob, void> | null;
  private readonly mode: QueueFactoryMode;

  constructor(
    factory: BullmqQueueFactory,
    private readonly pipeline: MealAnalysisPipeline,
  ) {
    super();
    this.mode = factory.mode;
    const handle = factory.createQueue<MealAnalysisJob>({
      name: MEAL_ANALYSIS_QUEUE_NAME,
      runtimeKey: MEAL_ANALYSIS_QUEUE_NAME,
      processor: async (job) => {
        await this.pipeline.analyze(job.data);
      },
    });
    this.queue = handle.queue;
  }

  get canRunInline(): boolean {
    return this.mode !== 'api';
  }

  async enqueue(job: MealAnalysisJob): Promise<void> {
    if (!this.queue) {
      if (!this.canRunInline) {
        // api 角色却没有队列：部署缺配置。宁可让请求失败，也不要在 HTTP
        // 进程里同步跑一次 LLM 分析。
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'dependency',
            code: 'DEPENDENCY_UNAVAILABLE',
            cause: 'meal_analysis_queue_not_configured',
          }),
        );
      }
      await this.pipeline.analyze(job);
      return;
    }

    try {
      // 不使用确定性 jobId：旧 revision 的冗余 job 由 pipeline 的幂等检查跳过；
      // 失败 job 在保留期内仍可用同 revision 重新入队，而不会被同 jobId 挡住。
      await this.queue.add(MEAL_ANALYSIS_JOB_NAME, job);
    } catch (error) {
      if (!this.canRunInline) {
        this.logger.error(
          `Failed to enqueue meal analysis job; this is the api role, refusing the synchronous fallback: ${
            error instanceof Error ? error.message : String(error)
          }`,
          error instanceof Error ? error.stack : undefined,
        );
        throw new DomainFailureException(
          createDomainFailure({
            kind: 'dependency',
            code: 'DEPENDENCY_UNAVAILABLE',
            cause: 'meal_analysis_enqueue_failed',
          }),
        );
      }
      // Redis 配置但断连时回退到同步处理，避免请求直接 500。
      this.logger.error(
        `Failed to enqueue meal analysis job, processing inline: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
      await this.pipeline.analyze(job);
    }
  }
}
