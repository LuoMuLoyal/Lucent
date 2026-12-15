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
 * Inbound port for medicine-reminder due events.
 *
 * Reminder's scheduler depends on this port (not the adapter class).
 * Default Gate keeps proactive off, so ingested observations are filtered
 * until policy opens.
 */
export abstract class ReminderDueIngress {
  abstract ingest(event: ReminderDueEvent): Promise<ReceiveResult | 'closing'>;
}
