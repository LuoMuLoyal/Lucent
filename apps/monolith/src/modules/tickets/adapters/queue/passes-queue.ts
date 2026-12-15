import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { BullmqQueueFactory } from '../../../../common/queue/queue.factory.js';
import { QUEUE_NAMES } from '../../../../common/queue/queue-names.js';
import { TicketPasses } from '../../application/services/passes.js';

/** BullMQ queue for the high-frequency ticket pass tick. */
export const TICKET_PASSES_QUEUE_NAME = QUEUE_NAMES.ticketPasses;

/** Stable scheduler id for upsertJobScheduler. */
const SCHEDULER_TICKET_PASSES = 'ticket-passes';

/** Job name the worker processor dispatches on. */
const JOB_TICKET_PASSES = 'ticket-passes';

/** Pass interval — matches dsh-superagent-prototype passes.ts (2s). */
export const TICKET_PASSES_EVERY_MS = 2_000;

/**
 * Owns the `ticket-passes` repeatable job (ADR-0025 ownership: module-local).
 *
 * Every 2 seconds the worker calls {@link TicketPasses.request}. Idle ticks
 * run pure code only — `evaluateDue` must not call a model.
 */
@Injectable()
export class TicketPassesQueue implements OnModuleInit {
  private readonly logger = new Logger(TicketPassesQueue.name);
  private queue: Queue | null = null;

  constructor(
    private readonly factory: BullmqQueueFactory,
    private readonly passes: TicketPasses,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.registerSchedule();
  }

  async registerSchedule(): Promise<void> {
    if (!this.factory.isAvailable) {
      this.logger.log('Ticket passes disabled; REDIS_URL not configured');
      return;
    }
    if (!this.factory.consumes) {
      this.logger.log(
        'Ticket passes skipped: this process does not consume queues (WORKER_MODE=api).',
      );
      return;
    }
    if (this.queue != null) {
      this.logger.debug('Ticket passes schedule already registered');
      return;
    }

    const handle = this.factory.createQueue({
      name: TICKET_PASSES_QUEUE_NAME,
      runtimeKey: TICKET_PASSES_QUEUE_NAME,
      workerConcurrency: 1,
      processor: async (job) => {
        if (job.name !== JOB_TICKET_PASSES) {
          this.logger.warn(`Unknown ticket-passes job name: ${job.name}`);
          return;
        }
        this.passes.request();
        await this.passes.pump();
      },
    });
    this.queue = handle.queue;

    if (this.queue == null) {
      return;
    }
    try {
      await this.queue.upsertJobScheduler(
        SCHEDULER_TICKET_PASSES,
        { every: TICKET_PASSES_EVERY_MS },
        { name: JOB_TICKET_PASSES, data: {} },
      );
      this.logger.log(
        `Ticket passes repeatable job registered (every ${String(TICKET_PASSES_EVERY_MS)}ms)`,
      );
    } catch (error) {
      this.logger.error(
        'Failed to register the ticket-passes repeatable job; it will not run until the next restart',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
