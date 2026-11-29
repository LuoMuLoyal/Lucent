import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { BullmqQueueFactory } from '../../../../common/queue/queue.factory.js';
import { QUEUE_NAMES } from '../../../../common/queue/queue-names.js';
import {
  REMINDER_SCHEDULER_CRON,
  ReminderDispatcher,
} from '../../application/ports/delivery-services.js';
import type { ReminderDispatchSchedulerPort } from '../../application/ports/reminder-dispatch-scheduler.js';

/** BullMQ queue name for the high-frequency reminder-dispatch job. */
export const REMINDER_QUEUE_NAME = QUEUE_NAMES.reminderDispatch;

/** Stable scheduler id — `upsertJobScheduler` keys repeatable jobs by it. */
const SCHEDULER_REMINDER = 'reminder-dispatch';

/** Job name the worker processor dispatches on. */
const JOB_REMINDER = 'reminder-dispatch';

/**
 * Owns the `reminder-dispatch` repeatable job (ADR-0025).
 *
 * The queue and its processor used to live in `common/queue/cron-jobs.service.ts`
 * purely because that is where the other repeatable jobs were registered. That
 * put a business call — `dispatchDueReminders()` — inside the shared layer, and
 * `common/` had to import the whole `reminder` module to reach it.
 * `common/` is a leaf: it may know a queue *name*, never a business module.
 *
 * The queue is unchanged (same name, same minute cadence, same dedicated queue
 * so a slow dispatch cannot delay `lifecycle-refresh` or
 * `retention-cleanup`); only its owner moved. The owning module now
 * registers its own repeatable job, which is also what makes the fan-out
 * consumers in `subscriptions.ts` and the cron jobs consistent: both are
 * declared by the module that runs them.
 */
@Injectable()
export class ReminderDispatchQueue
  implements OnModuleInit, ReminderDispatchSchedulerPort
{
  private readonly logger = new Logger(ReminderDispatchQueue.name);
  private queue: Queue | null = null;

  constructor(
    private readonly factory: BullmqQueueFactory,
    private readonly schedulerService: ReminderDispatcher,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.registerSchedule();
  }

  /**
   * Port 实现：建立队列并注册周期性派发任务。
   *
   * Redis 未配置时静默跳过（本地开发与 e2e 无 Redis），而不是让启动失败。
   */
  async registerSchedule(): Promise<void> {
    if (!this.factory.isAvailable) {
      this.logger.log('Reminder dispatch disabled; REDIS_URL not configured');
      return;
    }
    // 只有消费角色才注册周期任务：注册写的是 Redis 里的 scheduler 定义，
    // 而消费它的是本进程的 Worker。api 角色既不建 Worker 也不跑这些任务，
    // 让它注册等于把「谁负责这条周期任务」写在不负责执行的进程上。
    if (!this.factory.consumes) {
      this.logger.log(
        'Reminder dispatch skipped: this process does not consume queues (WORKER_MODE=api).',
      );
      return;
    }
    if (this.queue != null) {
      // 幂等：重复调用只更新已存在的任务定义，不产生第二条节奏。
      this.logger.debug('Reminder dispatch schedule already registered');
      return;
    }

    const handle = this.factory.createQueue({
      name: REMINDER_QUEUE_NAME,
      runtimeKey: REMINDER_QUEUE_NAME,
      processor: async (job) => {
        if (job.name !== JOB_REMINDER) {
          this.logger.warn(`Unknown reminder job name: ${job.name}`);
          return;
        }
        await this.schedulerService.dispatchDueReminders();
      },
    });
    this.queue = handle.queue;

    if (this.queue == null) {
      return;
    }
    try {
      await this.queue.upsertJobScheduler(
        SCHEDULER_REMINDER,
        // UTC matches the production container timezone (node:26-alpine).
        { pattern: REMINDER_SCHEDULER_CRON, tz: 'UTC' },
        { name: JOB_REMINDER, data: {} },
      );
      this.logger.log('Reminder dispatch repeatable job registered');
    } catch (error) {
      this.logger.error(
        'Failed to register the reminder-dispatch repeatable job; it will not run until the next restart',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
