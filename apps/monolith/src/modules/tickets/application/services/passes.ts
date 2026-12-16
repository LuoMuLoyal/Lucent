import { Injectable, Logger } from '@nestjs/common';

import type { ReceiveResult, ReceiveTriggerInput } from '../../domain/model.js';
import { AgentDispatchStore } from '../../domain/store.js';
import { AssignmentDispatcher } from './assignment-dispatcher.js';
import { AssignmentHealth } from './assignment-health.js';
import { AgentDispatchEngine } from './dispatch-engine.js';

/** Keep filtered Trigger rows this long for admin debugging. */
export const FILTERED_TRIGGER_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Coordinates periodic and on-demand passes that advance due dispatch work.
 *
 * Aligns with dsh-superagent-prototype `passes.ts`: coalesce concurrent
 * callers, never wake a model from the idle tick. Source adapters call
 * {@link receive}; the BullMQ queue adapter calls {@link request}.
 */
@Injectable()
export class TicketPasses {
  private readonly logger = new Logger(TicketPasses.name);
  private pumping: Promise<void> | undefined;
  private pumpAgain: Promise<void> | undefined;
  private closing = false;

  constructor(
    private readonly engine: AgentDispatchEngine,
    private readonly assignments: AssignmentDispatcher,
    private readonly health: AssignmentHealth,
    private readonly store: AgentDispatchStore,
  ) {}

  markClosing(): void {
    this.closing = true;
  }

  async receive(
    input: ReceiveTriggerInput,
  ): Promise<ReceiveResult | 'closing'> {
    if (this.closing) {
      return 'closing';
    }
    const result = await this.engine.receive(input);
    // stored → may need Eval; routed already skipped Eval but Pass can still
    // drain other threads' queues on the same tick.
    if (result === 'stored' || result === 'routed') {
      this.request();
    }
    return result;
  }

  /** Schedule a pass; concurrent callers coalesce into one follow-up. */
  request(): void {
    void this.pump().catch((error: unknown) => {
      this.logger.error(
        'A ticket pass failed',
        error instanceof Error ? error.stack : String(error),
      );
    });
  }

  async pump(): Promise<void> {
    if (this.closing) {
      return;
    }
    if (this.pumping == null) {
      this.pumping = this.pumpOnce().finally(() => {
        this.pumping = undefined;
      });
      return this.pumping;
    }
    const next = (): Promise<void> => {
      this.pumpAgain = undefined;
      return this.pump();
    };
    this.pumpAgain ??= this.pumping.then(next, next);
    return this.pumpAgain;
  }

  private async pumpOnce(): Promise<void> {
    if (this.closing) {
      return;
    }
    await this.engine.evaluateDue();
    await this.assignments.deliverDue();
    await this.health.checkStale();
    const before = new Date(Date.now() - FILTERED_TRIGGER_RETENTION_MS);
    const removed = await this.store.deleteFilteredTriggersBefore(before);
    if (removed > 0) {
      this.logger.debug(
        `purged ${String(removed)} filtered triggers older than retention`,
      );
    }
  }
}
