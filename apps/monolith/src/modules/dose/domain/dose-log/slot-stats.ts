/**
 * Shared adherence accounting for one calendar day's medication reminder slots.
 *
 * The denominator is **due slots** only (confirmed, skipped, or past-due
 * unconfirmed); future slots never lower adherence in advance. A reminder slot
 * is due once its local scheduled minute has passed (no grace), while the
 * `overdueUnconfirmed` label still applies the product grace period so a just-
 * missed dose is not called overdue immediately.
 *
 * Temporary dose logs (no reminder id) have no stable reminder slot and are
 * deliberately excluded from the denominator. Empty coverage produces
 * `state: 'unknown'` and `value: null`; a real zero (all due slots missed) is
 * `state: 'observed'`, `value: 0`.
 */
import type {
  ObservedMetricCoverage,
  ObservedMetricSource,
  ObservedMetricState,
} from '../../../../common/index.js';

/** Minutes after the scheduled time before an unconfirmed slot is "overdue". */
export const MEDICATION_SLOT_GRACE_MINUTES = 30;

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** Named constants keep the slot arithmetic readable without magic literals. */
enum SlotStatConstant {
  PercentScale = 100,
  MaxHour = 23,
  MaxMinute = 59,
  PrioritySkipped = 3,
  PriorityTaken = 4,
  DstProbeMinusTwoDays = -48,
  DstProbeMinusOneDay = -24,
  DstProbePlusOneDay = 24,
  DstProbePlusTwoDays = 48,
}

const MAX_HOUR: number = SlotStatConstant.MaxHour;
const MAX_MINUTE: number = SlotStatConstant.MaxMinute;

const DST_PROBE_HOUR_OFFSETS = [
  SlotStatConstant.DstProbeMinusTwoDays,
  SlotStatConstant.DstProbeMinusOneDay,
  0,
  SlotStatConstant.DstProbePlusOneDay,
  SlotStatConstant.DstProbePlusTwoDays,
] as const;

export interface MedicationSlotReminderFact {
  id: string;
  currentMedicineId: string | null;
  scheduledHour: number;
  scheduledMinute: number;
  daysOfWeek: unknown;
  startDate: Date | null;
  endDate: Date | null;
}

export interface MedicationSlotDoseFact {
  currentMedicineId: string | null;
  reminderId: string | null;
  status: 'taken' | 'skipped' | 'planned' | 'missed';
  scheduledFor: Date;
  scheduledTime: string | null;
}

export interface MedicationSlotStats {
  value: number | null;
  state: ObservedMetricState;
  coverage: ObservedMetricCoverage;
  sources: ObservedMetricSource[];
  observedCount: number;
  expectedCount: number | null;
  takenCount: number;
  skippedCount: number;
  unconfirmedCount: number;
  overdueUnconfirmedCount: number;
  windowStart: string;
  windowEnd: string;
}

export interface MedicationSlotStatsInput {
  date: string;
  reminders: readonly MedicationSlotReminderFact[];
  doseLogs: readonly MedicationSlotDoseFact[];
  timezone: string | null;
  now: Date;
  graceMinutes?: number;
}

type SlotStatus = 'taken' | 'skipped' | 'unconfirmed' | 'overdueUnconfirmed';

const DEFAULT_TIMEZONE = 'Asia/Shanghai';

export function buildMedicationSlotStats(
  input: MedicationSlotStatsInput,
): MedicationSlotStats {
  const day = parseDateOnlyUtc(input.date);
  if (day == null) {
    return {
      value: null,
      state: 'unknown',
      coverage: 'none',
      sources: [],
      observedCount: 0,
      expectedCount: null,
      takenCount: 0,
      skippedCount: 0,
      unconfirmedCount: 0,
      overdueUnconfirmedCount: 0,
      windowStart: input.date,
      windowEnd: input.date,
    };
  }
  const graceMinutes = input.graceMinutes ?? MEDICATION_SLOT_GRACE_MINUTES;
  const timezone = normalizeTimezone(input.timezone);
  const reminders = input.reminders.filter((reminder) =>
    reminderMatchesDate(reminder, day),
  );
  const schedules = reminders.flatMap((reminder) => {
    if (reminder.currentMedicineId == null) return [];
    const scheduledTime = formatScheduledTime(
      reminder.scheduledHour,
      reminder.scheduledMinute,
    );
    return [
      {
        key: slotKey(
          reminder.currentMedicineId,
          reminder.id,
          input.date,
          scheduledTime,
        ),
        scheduledTime,
      },
    ];
  });

  const loggedBySlot = new Map<string, MedicationSlotDoseFact['status']>();
  for (const log of input.doseLogs) {
    if (log.reminderId == null || log.currentMedicineId == null) continue;
    if (formatDateUtc(log.scheduledFor) !== input.date) continue;
    const scheduledTime =
      normalizeScheduledTime(log.scheduledTime) ??
      schedules.find((schedule) =>
        schedule.key.startsWith(
          `${log.currentMedicineId ?? ''}|${log.reminderId ?? ''}|${input.date}|`,
        ),
      )?.scheduledTime ??
      null;
    if (scheduledTime == null) continue;
    const key = slotKey(
      log.currentMedicineId,
      log.reminderId,
      input.date,
      scheduledTime,
    );
    const previous = loggedBySlot.get(key);
    if (
      previous == null ||
      statusPriority(log.status) > statusPriority(previous)
    ) {
      loggedBySlot.set(key, log.status);
    }
  }

  let takenCount = 0;
  let skippedCount = 0;
  let unconfirmedCount = 0;
  let overdueUnconfirmedCount = 0;
  let dueUnconfirmedCount = 0;

  for (const schedule of schedules) {
    const logged = loggedBySlot.get(schedule.key);
    const scheduledInstant = resolveScheduledInstant(
      input.date,
      schedule.scheduledTime,
      timezone,
    );
    const overdueMinutes =
      scheduledInstant == null
        ? null
        : Math.floor(
            (input.now.getTime() - scheduledInstant.getTime()) / MINUTE_MS,
          );
    const status = resolveSlotStatus(logged, overdueMinutes, graceMinutes);
    switch (status) {
      case 'taken':
        takenCount += 1;
        break;
      case 'skipped':
        skippedCount += 1;
        break;
      case 'overdueUnconfirmed':
        overdueUnconfirmedCount += 1;
        dueUnconfirmedCount += 1;
        break;
      case 'unconfirmed':
        unconfirmedCount += 1;
        if (overdueMinutes != null && overdueMinutes >= 0) {
          dueUnconfirmedCount += 1;
        }
        break;
    }
  }

  const observedCount = takenCount + skippedCount;
  const expectedCount =
    takenCount + skippedCount + dueUnconfirmedCount > 0
      ? takenCount + skippedCount + dueUnconfirmedCount
      : null;
  const value =
    expectedCount == null
      ? null
      : Number(
          (
            (takenCount / expectedCount) *
            SlotStatConstant.PercentScale
          ).toFixed(0),
        );
  const state: ObservedMetricState =
    expectedCount == null ? 'unknown' : 'observed';
  const coverage: ObservedMetricCoverage =
    expectedCount == null
      ? 'none'
      : observedCount === expectedCount
        ? 'sufficient'
        : 'partial';

  return {
    value,
    state,
    coverage,
    sources: expectedCount == null ? [] : ['reminder_plan'],
    observedCount,
    expectedCount,
    takenCount,
    skippedCount,
    unconfirmedCount,
    overdueUnconfirmedCount,
    windowStart: day.toISOString(),
    windowEnd: new Date(day.getTime() + DAY_MS).toISOString(),
  };
}

function resolveSlotStatus(
  logged: MedicationSlotDoseFact['status'] | undefined,
  overdueMinutes: number | null,
  graceMinutes: number,
): SlotStatus {
  if (logged === 'taken') return 'taken';
  if (logged === 'skipped') return 'skipped';
  if (overdueMinutes == null || overdueMinutes < 0) return 'unconfirmed';
  if (overdueMinutes > graceMinutes) return 'overdueUnconfirmed';
  return 'unconfirmed';
}

function statusPriority(status: MedicationSlotDoseFact['status']): number {
  if (status === 'taken') return SlotStatConstant.PriorityTaken;
  if (status === 'skipped') return SlotStatConstant.PrioritySkipped;
  if (status === 'missed') return 2;
  return 1;
}

function slotKey(
  medicineId: string,
  reminderId: string,
  date: string,
  scheduledTime: string,
): string {
  return `${medicineId}|${reminderId}|${date}|${scheduledTime}`;
}

function reminderMatchesDate(
  reminder: MedicationSlotReminderFact,
  day: Date,
): boolean {
  if (reminder.startDate != null && day < reminder.startDate) return false;
  if (reminder.endDate != null && day > reminder.endDate) return false;
  if (!Array.isArray(reminder.daysOfWeek)) return true;
  const days = reminder.daysOfWeek.filter(
    (value): value is number => typeof value === 'number',
  );
  if (days.length === 0) return true;
  return days.includes(day.getUTCDay());
}

function formatScheduledTime(hour: number, minute: number): string {
  return `${pad2(hour)}:${pad2(minute)}`;
}

function normalizeScheduledTime(value: string | null): string | null {
  if (value == null) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (match == null) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > MAX_HOUR || minute > MAX_MINUTE) {
    return null;
  }
  return `${pad2(hour)}:${pad2(minute)}`;
}

function resolveScheduledInstant(
  date: string,
  scheduledTime: string,
  timezone: string,
): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const time = /^(\d{2}):(\d{2})$/.exec(scheduledTime);
  if (match == null || time == null) return null;
  const [, yearText, monthText, dayText] = match;
  const [, hourText, minuteText] = time;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute);
  const naiveDate = new Date(naiveUtc);
  if (
    naiveDate.getUTCFullYear() !== year ||
    naiveDate.getUTCMonth() !== month - 1 ||
    naiveDate.getUTCDate() !== day
  ) {
    return null;
  }

  const candidateOffsets = new Set<number>();
  for (const offset of DST_PROBE_HOUR_OFFSETS) {
    candidateOffsets.add(
      timezoneOffsetMinutes(new Date(naiveUtc + offset * HOUR_MS), timezone),
    );
  }
  const candidates = [...candidateOffsets]
    .map((offsetMinutes) => new Date(naiveUtc - offsetMinutes * MINUTE_MS))
    .filter((candidate) =>
      isSameLocalMinute(candidate, year, month, day, hour, minute, timezone),
    )
    .sort((left, right) => left.getTime() - right.getTime());
  return candidates[0] ?? null;
}

function normalizeTimezone(value: string | null): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length === 0) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed }).format(new Date(0));
    return trimmed;
    // eslint-disable-next-line error-handling/no-silent-catch -- invalid IANA zones fall back to the product default
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function timezoneOffsetMinutes(date: Date, timezone: string): number {
  const parts = zonedParts(date, timezone);
  const localAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
  );
  return Math.round((localAsUtc - date.getTime()) / MINUTE_MS);
}

function isSameLocalMinute(
  date: Date,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): boolean {
  const parts = zonedParts(date, timezone);
  return (
    parts.year === year &&
    parts.month === month &&
    parts.day === day &&
    parts.hour === hour &&
    parts.minute === minute
  );
}

function zonedParts(
  date: Date,
  timezone: string,
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const read = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
  };
}

function parseDateOnlyUtc(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match == null) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return parsed;
}

function formatDateUtc(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${String(year)}-${month}-${day}`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}
