import {
  Inject,
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import { RuntimeConfigService } from '../../config/runtime/runtime-config.service.js';
import type { RuntimeConfigPort } from '../../config/runtime/runtime-config.types.js';
import { BullmqQueueFactory } from './queue.factory.js';
import { QUEUE_NAMES } from './queue-names.js';
import {
  MealAnalysisSweeperService,
  MEAL_ANALYSIS_REAP_CRON,
  MEAL_ANALYSIS_REAP_JOB_NAME,
} from '../../modules/record/index.js';
import {
  RetentionService,
  DATA_RETENTION_CRON,
} from '../../modules/retention/index.js';
import {
  LifecycleService,
  LIFECYCLE_REFRESH_CRON,
} from '../../modules/suggestion/index.js';
import { WeeklyInsightSchedulerService } from '../../modules/notification/index.js';

/** BullMQ queue name for low-frequency cron jobs (lifecycle + retention). */
export const CRON_QUEUE_NAME = QUEUE_NAMES.cron;

/** Stable scheduler IDs — used by `upsertJobScheduler` for idempotent upsert. */
const SCHEDULER_DATA_RETENTION = 'retention-cleanup';
const SCHEDULER_LIFECYCLE = 'lifecycle-refresh';
const SCHEDULER_WEEKLY_INSIGHT = 'weekly-insight';
const SCHEDULER_MEAL_ANALYSIS_REAP = 'meal-analysis-reap';

/** Job names — the worker processor dispatches on these. */
const JOB_DATA_RETENTION = 'retention-cleanup';
const JOB_LIFECYCLE = 'lifecycle-refresh';
const JOB_WEEKLY_INSIGHT = 'weekly-insight';

/**
 * Registers and processes cron-driven tasks as BullMQ Repeatable Jobs.
 *
 * Replaces `@Cron` decorators with `queue.upsertJobScheduler()` so that
 * scheduling rules are stored in Redis and survive process restarts. In a
 * future multi-worker deployment, BullMQ's distributed dedup ensures each
 * repeatable job fires exactly once per cycle regardless of worker count.
 *
 * **Only low-frequency jobs live here.** `reminder-dispatch` (every minute)
 * moved to its owning module
 * (`reminder/services/dispatch-queue.service.ts`) under ADR-0025:
 * it needs its own queue so a slow dispatch cannot delay `lifecycle-refresh`
 * or `retention-cleanup`, and keeping a business call in this leaf layer
 * forced `common/` to import a business module.
 */
@Injectable()
export class CronJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CronJobsService.name);
  private cronQueue: Queue | null = null;
  /** Cron pattern currently registered for the meal-analysis reaper. */
  private mealReapCron: string | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly factory: BullmqQueueFactory,
    private readonly retentionService: RetentionService,
    private readonly lifecycleService: LifecycleService,
    private readonly weeklyInsightSchedulerService: WeeklyInsightSchedulerService,
    private readonly mealAnalysisSweeperService: MealAnalysisSweeperService,
    @Optional()
    @Inject(RuntimeConfigService)
    private readonly runtimeConfig?: RuntimeConfigPort,
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.factory.isAvailable) {
      this.logger.log('Cron jobs disabled; REDIS_URL not configured');
      return;
    }

    // 只有**消费角色**才注册周期任务（ADR-0025 之后的进程分工，见 worker-role.ts）。
    //
    // 为什么必须分开：注册期任务写的是 Redis 里的 scheduler 定义，而消费它的
    // 是本进程的 Worker。api 角色既不建 Worker、也不会去跑这些任务，让它注册
    // 等于把「谁负责这条周期任务」写在一个不负责执行的进程上 —— 结果是
    // api 重启会重置 cron 规则，而真正干活的 worker 什么都没变。
    //
    // `upsertJobScheduler` 是幂等的，所以历史上两边都注册并没有造成重复执行；
    // 但那只是运气，不是设计。
    if (!this.factory.consumes) {
      this.logger.log(
        'Cron jobs skipped: this process does not consume queues (WORKER_MODE=api).',
      );
      return;
    }

    // Low-frequency queue: retention (daily) + lifecycle (every 5 min)
    const cronHandle = this.factory.createQueue({
      name: CRON_QUEUE_NAME,
      runtimeKey: CRON_QUEUE_NAME,
      workerConcurrency: 2,
      processor: async (job) => {
        switch (job.name) {
          case JOB_DATA_RETENTION:
            await this.retentionService.cleanupExpiredData();
            return;
          case JOB_LIFECYCLE:
            await this.lifecycleService.refreshLifecycleStates();
            return;
          case JOB_WEEKLY_INSIGHT:
            await this.weeklyInsightSchedulerService.runTick();
            return;
          case MEAL_ANALYSIS_REAP_JOB_NAME:
            await this.mealAnalysisSweeperService.reapStaleAnalyses();
            return;
          default:
            this.logger.warn(`Unknown cron job name: ${job.name}`);
        }
      },
    });

    this.cronQueue = cronHandle.queue;

    await this.registerSchedulers();

    this.unsubscribe =
      this.runtimeConfig?.subscribe((snapshot) => {
        const pattern = snapshot.values[EnvKey.MEAL_ANALYSIS_REAP_CRON];
        if (typeof pattern !== 'string' || pattern === this.mealReapCron) {
          return;
        }
        void this.reapplyMealReapCron(pattern);
      }) ?? null;
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /**
   * Idempotently registers all repeatable job schedulers on their respective
   * queues.
   *
   * Uses `upsertJobScheduler` with stable scheduler IDs so that changing
   * a cron expression updates the rule in-place — no stale rules left
   * behind in Redis (which `queue.add({ repeat })` would do).
   *
   * All schedules use `tz: 'UTC'` to match the production container timezone
   * (node:26-alpine defaults to UTC).
   */
  private async registerSchedulers(): Promise<void> {
    const registrations: Promise<unknown>[] = [];
    this.mealReapCron = this.readMealReapCron();

    if (this.cronQueue != null) {
      const cronQueue = this.cronQueue;
      // Clean up the stale `reminder-dispatch` scheduler left behind by the
      // 2026-07-29 queue split. BullMQ repeatable schedulers persist in Redis
      // until explicitly removed, so the old rule on this queue would keep
      // firing `reminder-dispatch` here even though the job now belongs to
      // `reminder` (ADR-0025) and registers its own scheduler.
      registrations.push(
        cronQueue.removeJobScheduler('reminder-dispatch'),
        cronQueue.upsertJobScheduler(
          SCHEDULER_DATA_RETENTION,
          { pattern: DATA_RETENTION_CRON, tz: 'UTC' },
          { name: JOB_DATA_RETENTION, data: {} },
        ),
        cronQueue.upsertJobScheduler(
          SCHEDULER_LIFECYCLE,
          { pattern: LIFECYCLE_REFRESH_CRON, tz: 'UTC' },
          { name: JOB_LIFECYCLE, data: {} },
        ),
        cronQueue.upsertJobScheduler(
          SCHEDULER_WEEKLY_INSIGHT,
          { pattern: '* * * * *', tz: 'UTC' },
          { name: JOB_WEEKLY_INSIGHT, data: {} },
        ),
        cronQueue.upsertJobScheduler(
          SCHEDULER_MEAL_ANALYSIS_REAP,
          { pattern: this.mealReapCron, tz: 'UTC' },
          { name: MEAL_ANALYSIS_REAP_JOB_NAME, data: {} },
        ),
      );
    }

    try {
      await Promise.all(registrations);
      this.logger.log('Cron repeatable jobs registered');
    } catch (error) {
      this.logger.error(
        'Failed to register cron repeatable jobs; scheduled tasks will not run until next restart',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  /** Published cron when present, otherwise the code baseline. */
  private readMealReapCron(): string {
    const pattern =
      this.runtimeConfig?.getSnapshot().values[EnvKey.MEAL_ANALYSIS_REAP_CRON];
    return typeof pattern === 'string' ? pattern : MEAL_ANALYSIS_REAP_CRON;
  }

  /**
   * Re-upserts the reaper's repeatable job with the published pattern. BullMQ
   * keys repeatable jobs by scheduler id, so this replaces the rule in place
   * instead of leaving the previous schedule running.
   *
   * A failure here is a warning: the old rule keeps firing, and the next
   * snapshot push retries the same call.
   */
  private async reapplyMealReapCron(pattern: string): Promise<void> {
    const queue = this.cronQueue;
    if (queue == null) {
      return;
    }
    try {
      await queue.upsertJobScheduler(
        SCHEDULER_MEAL_ANALYSIS_REAP,
        { pattern, tz: 'UTC' },
        { name: MEAL_ANALYSIS_REAP_JOB_NAME, data: {} },
      );
      this.mealReapCron = pattern;
      this.logger.log(`Meal-analysis reaper rescheduled: ${pattern}`);
    } catch (error) {
      this.logger.warn(
        `Failed to reschedule the meal-analysis reaper to "${pattern}": ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
