import { Injectable, Logger } from '@nestjs/common';

import { now, parseDateOnly } from '../../../../common/index.js';
import { IUserContextReader } from '../../../context/index.js';
import { ReminderEntryReaderPort } from '../../../reminder/index.js';
import { DoseLogEntryReaderPort } from '../../domain/dose-log/dose-log-facts.js';
import {
  buildMedicationSlotStats,
  MEDICATION_SLOT_GRACE_MINUTES,
} from '../../domain/dose-log/slot-stats.js';
import type { DoseSlotStatsResource } from '../ports/dose-log-resource.js';

/**
 * One calendar day's due-slot adherence statistics.
 *
 * This is the single backend denominator source for medication adherence:
 * reminder slots scheduled for the requested user-local date, combined with
 * that date's dose logs. The result is flattened into the ObservedMetric
 * contract plus explicit slot counts so consumers do not re-derive them.
 */
@Injectable()
export class DoseSlotStatsForDate {
  private readonly logger = new Logger(DoseSlotStatsForDate.name);

  constructor(
    private readonly doseLogReader: DoseLogEntryReaderPort,
    private readonly reminderReader: ReminderEntryReaderPort,
    private readonly contextReader: IUserContextReader,
  ) {}

  async get(userId: string, date: string): Promise<DoseSlotStatsResource> {
    const day = parseDateOnly(date);
    const [doseLogs, reminders, currentMedicines, context] = await Promise.all([
      this.doseLogReader.listFactsInRange(userId, day, day),
      this.reminderReader.listActiveFacts(userId),
      this.reminderReader.listCurrentMedicines(userId),
      this.contextReader.getForUser(userId).match(
        (value) => value,
        (failure) => {
          this.logger.warn(
            `DoseSlotStatsForDate context read failed (${failure.code}); using default timezone.`,
          );
          return null;
        },
      ),
    ]);

    const currentIds = new Set(currentMedicines.map((item) => item.id));
    const remindersForDate = reminders.filter(
      (reminder) =>
        reminder.currentMedicineId != null &&
        currentIds.has(reminder.currentMedicineId),
    );
    const timezone = context?.profile.timezone ?? null;
    const stats = buildMedicationSlotStats({
      date,
      reminders: remindersForDate,
      doseLogs: doseLogs.map((log) => ({
        currentMedicineId: log.currentMedicineId,
        reminderId: log.reminderId,
        status: log.status,
        scheduledFor: log.scheduledFor,
        scheduledTime: log.scheduledTime,
      })),
      timezone,
      now: now(),
      graceMinutes: MEDICATION_SLOT_GRACE_MINUTES,
    });

    return stats;
  }
}
