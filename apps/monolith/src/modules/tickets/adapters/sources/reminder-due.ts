import { Injectable } from '@nestjs/common';

import { TicketPasses } from '../../application/services/passes.js';
import type { ReceiveResult } from '../../domain/model.js';

export interface ReminderDueEvent {
  readonly userId: string;
  readonly reminderId: string;
  /** ISO instant used for idempotency with the reminder delivery. */
  readonly scheduledFor: Date;
  readonly localHour?: number;
  readonly label?: string | null;
}

/**
 * Reminder-due Source: turns a dispatched medicine reminder into a Trigger.
 *
 * Default Gate keeps proactive off, so these land as `filtered` until a later
 * phase opens the policy. The path exists so Pass / Eval plumbing is exercised
 * by a real producer.
 */
@Injectable()
export class ReminderDueSource {
  constructor(private readonly passes: TicketPasses) {}

  async ingest(event: ReminderDueEvent): Promise<ReceiveResult | 'closing'> {
    const scheduledIso = event.scheduledFor.toISOString();
    return this.passes.receive({
      userId: event.userId,
      source: 'reminder',
      sourceEventId: `due:${event.reminderId}:${scheduledIso}`,
      threadKey: `reminder:${event.reminderId}`,
      payload: {
        kind: 'observation',
        reminderId: event.reminderId,
        scheduledFor: scheduledIso,
        ...(event.localHour == null ? {} : { localHour: event.localHour }),
        ...(event.label == null ? {} : { label: event.label }),
      },
    });
  }
}
