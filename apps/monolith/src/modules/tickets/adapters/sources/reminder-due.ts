import { Injectable } from '@nestjs/common';

import {
  ReminderDueIngress,
  type ReminderDueEvent,
} from '../../application/ports/reminder-due-ingress.js';
import { TicketPasses } from '../../application/services/passes.js';
import type { ReceiveResult } from '../../domain/model.js';

/**
 * Adapter: reminder-due → TicketPasses.receive (observation Trigger).
 *
 * Default Gate keeps proactive off, so these land as `filtered` until policy
 * opens. The path still exercises Pass / Eval plumbing from a real producer.
 */
@Injectable()
export class ReminderDueSource extends ReminderDueIngress {
  constructor(private readonly passes: TicketPasses) {
    super();
  }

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
