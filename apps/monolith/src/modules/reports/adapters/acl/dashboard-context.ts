import { Injectable, Logger, Optional } from '@nestjs/common';
import { createDomainFailure } from '../../../../common/result/index.js';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import {
  summarizeWaterMetrics,
  toObservedWaterMetric,
} from '../../../../common/index.js';
import {
  formatDateOnly,
  parseDateOnly,
  now,
  nowIsoString,
} from '../../../../common/index.js';
import type {
  ObservedMetric,
  ObservedMetricSource,
  WaterMetricInput,
} from '../../../../common/index.js';
import {
  DoseLogStatus,
  MealAnalysisStatus,
  RecordKind,
} from '../../../../common/contracts/prisma.js';
import { DailyRecordReaderPort } from '../../../record/index.js';
import {
  buildMedicationSlotStats,
  DoseLogEntryReaderPort,
} from '../../../dose/index.js';
import { IUserContextReader } from '../../../context/index.js';
import { ReminderEntryReaderPort } from '../../../reminder/index.js';
import type { ReminderEntryFact } from '../../../reminder/index.js';
import { IUserSettingsPort } from '../../../settings/index.js';
import { parseMoodScore } from '../../../record/index.js';
import { parseMealRecordPayload } from '../../../meal/index.js';
import {
  REPORT_RANGE_CUSTOM,
  REPORT_RANGE_LAST_30_DAYS,
  REPORT_RANGE_LAST_7_DAYS,
} from '../../application/read_models/dashboard/report-range.js';
import type {
  DashboardContextPort,
  ReportDashboardQuery,
} from '../../application/ports/dashboard.js';
import type {
  ObservedMedicationMetric,
  ReportDashboardFacts,
} from '../../application/read_models/dashboard/metrics.types.js';
import {
  REPORT_QUERY_REASON,
  type ReportQueryReason,
} from '../../domain/dashboard/query-reasons.js';
import { parseSymptomSeverityScore } from '../../domain/dashboard/dimension-values.js';

const DAY_MS = 86_400_000;

/** Minimal daily-record fact shape consumed by the dashboard projections. */
interface DashboardRecordFact {
  id?: string | undefined;
  occurredAt: Date;
  kind: RecordKind;
  title?: string | null | undefined;
  value: string | null;
  unit: string | null;
  payload: unknown;
  mealAnalysisStatus?: string | null | undefined;
}

interface DoseLogFactLike {
  currentMedicineId: string | null;
  reminderId: string | null;
  scheduledFor: Date;
  scheduledTime: string | null;
  status: DoseLogStatus;
}

@Injectable()
export class ReportsContextService implements DashboardContextPort {
  private readonly logger = new Logger(ReportsContextService.name);

  constructor(
    private readonly userSettingsService: IUserSettingsPort,
    private readonly dailyRecordReader: DailyRecordReaderPort,
    private readonly doseLogReader: DoseLogEntryReaderPort,
    @Optional()
    private readonly reminderReader?: ReminderEntryReaderPort,
    @Optional()
    private readonly contextReader?: IUserContextReader,
  ) {}

  async build(
    userId: string,
    query: ReportDashboardQuery,
  ): Promise<ReportDashboardFacts> {
    const range = query.range ?? REPORT_RANGE_LAST_7_DAYS;
    const endDate = this.resolveEndDate(range, query);
    const startDate = this.resolveStartDate(endDate, range, query);

    const [settings, doseLogs, records, reminders, context] = await Promise.all(
      [
        this.userSettingsService.getSettings(userId),
        this.doseLogReader.listFactsInRange(userId, startDate, endDate),
        this.dailyRecordReader.listFactsInRange(userId, startDate, endDate),
        this.reminderReader?.listActiveFacts(userId) ?? Promise.resolve([]),
        this.contextReader?.getForUser(userId).match(
          (value) => value,
          (failure) => {
            this.logger.warn(
              `ReportsContextService context read failed (${failure.code}); using default timezone.`,
            );
            return null;
          },
        ) ?? Promise.resolve(null),
      ],
    );

    const mealEstimateFacts = this.buildMealEstimateFacts(
      records,
      startDate,
      endDate,
    );
    const observedWaterSeries = this.buildObservedWaterSeries(
      records,
      startDate,
      endDate,
    );
    const observedMedicationSeries = this.buildObservedMedicationSeries(
      doseLogs,
      startDate,
      endDate,
      reminders,
      context?.profile.timezone ?? null,
    );
    const sleepFacts = this.buildSleepFacts(records, startDate, endDate);
    const observedMoodSeries = this.buildObservedMoodSeries(
      records,
      startDate,
      endDate,
    );
    const observedSymptomSeries = this.buildObservedSymptomSeries(
      records,
      startDate,
      endDate,
    );
    const observedMealSeries = this.buildObservedMealSeries(
      records,
      startDate,
      endDate,
    );
    const observedActivitySeries = this.buildObservedActivitySeries(
      records,
      startDate,
      endDate,
    );

    return {
      range,
      startDate,
      endDate,
      generatedAt: nowIsoString(),
      digestEnabled: settings.digestEnabled,
      // Scalar series remain for metric sparkline and presenter
      // (findings/patterns). Trend values are extracted from
      // observedMedicationSeries in computation.service.ts to
      // ensure unknown days are omitted, not zero-filled.
      medicationSeries: observedMedicationSeries.map((metric) =>
        metric.value == null ? 0 : metric.value,
      ),
      observedMedicationSeries,
      // Scalar water series for metric sparkline and presenter.
      // Trend values use observedWaterSeries directly (see computation).
      waterSeries: observedWaterSeries.map((metric) =>
        metric.value == null ? 0 : Number((metric.value / 1000).toFixed(2)),
      ),
      observedWaterSeries,
      sleepSeries: sleepFacts.scalar,
      observedSleepSeries: sleepFacts.observed,
      moodSeries: observedMoodSeries.map((metric) => metric.value ?? 0),
      observedMoodSeries,
      symptomSeries: observedSymptomSeries.map((metric) => metric.value ?? 0),
      observedSymptomSeries,
      mealSeries: observedMealSeries.map((metric) => metric.value ?? 0),
      observedMealSeries,
      activitySeries: observedActivitySeries.map((metric) => metric.value ?? 0),
      observedActivitySeries,
      recordIdsByDate: {
        water: this.buildRecordIdIndex(records, RecordKind.water),
        sleep: this.buildRecordIdIndex(records, RecordKind.sleep),
        mood: this.buildRecordIdIndex(records, RecordKind.mood),
        symptom: this.buildRecordIdIndex(records, RecordKind.symptom),
        meal: this.buildRecordIdIndex(records, RecordKind.meal),
        activity: this.buildRecordIdIndex(records, RecordKind.activity),
      },
      mealEstimateSeries: mealEstimateFacts.series,
      mealEstimateTrackedDays: mealEstimateFacts.series.filter(
        (value) => value > 0,
      ).length,
      mealEstimateBreakdown: mealEstimateFacts.breakdown,
    };
  }

  private buildObservedMedicationSeries(
    doseLogs: DoseLogFactLike[],
    startDate: Date,
    endDate: Date,
    reminders: ReminderEntryFact[],
    timezone: string | null,
  ): ObservedMedicationMetric[] {
    if (this.reminderReader != null) {
      const currentTime = now();
      return this.eachDay(startDate, endDate).map((date) =>
        buildMedicationSlotStats({
          date: this.toDateString(date),
          reminders,
          doseLogs,
          timezone,
          now: currentTime,
        }),
      );
    }

    const slotsByDay = new Map<string, Map<string, DoseLogStatus>>();

    for (const log of doseLogs) {
      if (log.reminderId == null) continue;
      const day = this.toDateString(log.scheduledFor);
      const slotKey = [log.reminderId, day, log.scheduledTime ?? ''].join('|');
      const slots = slotsByDay.get(day) ?? new Map<string, DoseLogStatus>();
      const previous = slots.get(slotKey);
      if (
        previous == null ||
        this.medicationStatusPriority(log.status) >
          this.medicationStatusPriority(previous)
      ) {
        slots.set(slotKey, log.status);
      }
      slotsByDay.set(day, slots);
    }

    return this.eachDay(startDate, endDate).map((date) => {
      const day = this.toDateString(date);
      const statuses = [...(slotsByDay.get(day)?.values() ?? [])];
      const expectedCount = statuses.length > 0 ? statuses.length : null;
      const takenCount = statuses.filter(
        (status) => status === DoseLogStatus.taken,
      ).length;
      const skippedCount = statuses.filter(
        (status) => status === DoseLogStatus.skipped,
      ).length;
      const unconfirmedCount = statuses.filter(
        (status) => status === DoseLogStatus.planned,
      ).length;
      const overdueUnconfirmedCount = statuses.filter(
        (status) => status === DoseLogStatus.missed,
      ).length;
      const observedCount = takenCount + skippedCount;
      return {
        value:
          observedCount === 0 || expectedCount == null
            ? null
            : Number(((takenCount / expectedCount) * 100).toFixed(0)),
        state: observedCount === 0 ? 'unknown' : 'observed',
        coverage:
          observedCount === 0
            ? 'none'
            : observedCount === expectedCount
              ? 'sufficient'
              : 'partial',
        sources: expectedCount == null ? [] : ['reminder_plan'],
        observedCount,
        expectedCount,
        takenCount,
        skippedCount,
        unconfirmedCount,
        overdueUnconfirmedCount,
        windowStart: date.toISOString(),
        windowEnd: new Date(date.getTime() + DAY_MS).toISOString(),
      } satisfies ObservedMedicationMetric;
    });
  }

  private buildObservedWaterSeries(
    records: DashboardRecordFact[],
    startDate: Date,
    endDate: Date,
  ): ObservedMetric<number>[] {
    const recordsByDay = new Map<string, WaterMetricInput[]>();

    for (const record of records) {
      if (record.kind !== RecordKind.water) {
        continue;
      }

      const day = this.toDateString(record.occurredAt);
      const dayRecords = recordsByDay.get(day) ?? [];
      dayRecords.push({ value: record.value, unit: record.unit });
      recordsByDay.set(day, dayRecords);
    }

    return this.eachDay(startDate, endDate).map((date) => {
      const day = this.toDateString(date);
      const summary = summarizeWaterMetrics(recordsByDay.get(day) ?? []);
      return toObservedWaterMetric(summary, date);
    });
  }

  // Sleep date convention: `occurredAt` is the wake date. Each data point
  // in the sleep series represents the sleep the user woke up on that day.
  private buildSleepFacts(
    records: DashboardRecordFact[],
    startDate: Date,
    endDate: Date,
  ): { observed: ObservedMetric<number>[]; scalar: number[] } {
    const durationByDay = new Map<string, number>();

    for (const record of records) {
      if (record.kind !== RecordKind.sleep) {
        continue;
      }

      const payload = this.asPlainRecord(record.payload);
      if (payload == null || typeof payload['durationMinutes'] !== 'number') {
        continue;
      }

      const hours = Number((payload['durationMinutes'] / 60).toFixed(1));
      if (hours <= 0) {
        continue;
      }

      const day = this.toDateString(record.occurredAt);
      durationByDay.set(day, hours);
    }

    const observed = this.eachDay(startDate, endDate).map((date) => {
      const day = this.toDateString(date);
      const hours = durationByDay.get(day);
      return this.toDailyObservedMetric(
        date,
        hours ?? null,
        hours == null ? 0 : 1,
        ['manual'],
      );
    });

    return {
      observed,
      scalar: observed.map((metric) => metric.value ?? 0),
    };
  }

  private buildObservedMoodSeries(
    records: DashboardRecordFact[],
    startDate: Date,
    endDate: Date,
  ): ObservedMetric<number>[] {
    const scoresByDay = new Map<string, number[]>();
    for (const record of records) {
      if (record.kind !== RecordKind.mood) continue;
      const score = parseMoodScore({
        value: record.value,
        payload: record.payload,
      });
      if (score == null) continue;
      const day = this.toDateString(record.occurredAt);
      const scores = scoresByDay.get(day) ?? [];
      scores.push(score);
      scoresByDay.set(day, scores);
    }

    return this.eachDay(startDate, endDate).map((date) => {
      const scores = scoresByDay.get(this.toDateString(date)) ?? [];
      const value =
        scores.length === 0
          ? null
          : Number(
              (
                scores.reduce((sum, score) => sum + score, 0) / scores.length
              ).toFixed(2),
            );
      return this.toDailyObservedMetric(date, value, scores.length, ['manual']);
    });
  }

  private buildObservedSymptomSeries(
    records: DashboardRecordFact[],
    startDate: Date,
    endDate: Date,
  ): ObservedMetric<number>[] {
    const severitiesByDay = new Map<string, number[]>();
    for (const record of records) {
      if (record.kind !== RecordKind.symptom) continue;
      const score = parseSymptomSeverityScore(record.payload);
      if (score == null) continue;
      const day = this.toDateString(record.occurredAt);
      const scores = severitiesByDay.get(day) ?? [];
      scores.push(score);
      severitiesByDay.set(day, scores);
    }

    return this.eachDay(startDate, endDate).map((date) => {
      const scores = severitiesByDay.get(this.toDateString(date)) ?? [];
      const value = scores.length === 0 ? null : Math.max(...scores);
      return this.toDailyObservedMetric(date, value, scores.length, ['manual']);
    });
  }

  private buildObservedMealSeries(
    records: DashboardRecordFact[],
    startDate: Date,
    endDate: Date,
  ): ObservedMetric<number>[] {
    const mealDays = new Map<
      string,
      { recordCount: number; analyzedCount: number }
    >();
    for (const record of records) {
      if (record.kind !== RecordKind.meal) continue;
      const day = this.toDateString(record.occurredAt);
      const entry = mealDays.get(day) ?? {
        recordCount: 0,
        analyzedCount: 0,
      };
      entry.recordCount += 1;
      if (this.isMealAnalyzed(record)) {
        entry.analyzedCount += 1;
      }
      mealDays.set(day, entry);
    }

    return this.eachDay(startDate, endDate).map((date) => {
      const entry = mealDays.get(this.toDateString(date));
      if (entry == null) {
        return this.toDailyObservedMetric(date, null, 0, ['manual']);
      }
      // A recorded-but-not-yet-analyzed meal is an observed zero, distinct
      // from a day with no meal record (state unknown / recorded: false).
      return this.toDailyObservedMetric(
        date,
        entry.analyzedCount,
        entry.recordCount,
        ['manual'],
      );
    });
  }

  private isMealAnalyzed(record: DashboardRecordFact): boolean {
    if (record.mealAnalysisStatus != null) {
      return record.mealAnalysisStatus === MealAnalysisStatus.analyzed;
    }
    return (
      parseMealRecordPayload(record.payload).mealAnalysis?.analysisStatus ===
      MealAnalysisStatus.analyzed
    );
  }

  private buildObservedActivitySeries(
    records: DashboardRecordFact[],
    startDate: Date,
    endDate: Date,
  ): ObservedMetric<number>[] {
    const countsByDay = new Map<string, number>();
    for (const record of records) {
      if (record.kind !== RecordKind.activity) continue;
      const day = this.toDateString(record.occurredAt);
      countsByDay.set(day, (countsByDay.get(day) ?? 0) + 1);
    }

    return this.eachDay(startDate, endDate).map((date) => {
      const count = countsByDay.get(this.toDateString(date));
      return this.toDailyObservedMetric(date, count ?? null, count ?? 0, [
        'manual',
      ]);
    });
  }

  private buildRecordIdIndex(
    records: DashboardRecordFact[],
    kind: RecordKind,
  ): Record<string, string[]> {
    const index: Record<string, string[]> = {};
    for (const record of records) {
      if (record.kind !== kind) continue;
      if (typeof record.id !== 'string' || record.id.length === 0) continue;
      const day = this.toDateString(record.occurredAt);
      const ids = index[day] ?? [];
      ids.push(record.id);
      index[day] = ids;
    }
    return index;
  }

  private toDailyObservedMetric(
    date: Date,
    value: number | null,
    observedCount: number,
    sources: ObservedMetricSource[],
  ): ObservedMetric<number> {
    const observed = value != null;
    return {
      value,
      state: observed ? 'observed' : 'unknown',
      coverage: observed ? 'sufficient' : 'none',
      sources: observed ? sources : [],
      observedCount: observed ? observedCount : 0,
      expectedCount: null,
      windowStart: date.toISOString(),
      windowEnd: new Date(date.getTime() + DAY_MS).toISOString(),
    };
  }

  private asPlainRecord(raw: unknown): Record<string, unknown> | null {
    return raw != null && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null;
  }

  private medicationStatusPriority(status: DoseLogStatus): number {
    if (status === DoseLogStatus.taken) return 4;
    if (status === DoseLogStatus.skipped) return 3;
    if (status === DoseLogStatus.missed) return 2;
    return 1;
  }

  private buildMealEstimateFacts(
    records: DashboardRecordFact[],
    startDate: Date,
    endDate: Date,
  ): {
    series: number[];
    breakdown: {
      analyzedDays: number;
      analyzingDays: number;
      failedDays: number;
    };
  } {
    const statusByDay = new Map<string, Set<MealAnalysisStatus>>();

    for (const record of records) {
      if (record.kind !== RecordKind.meal) {
        continue;
      }

      const status = parseMealRecordPayload(record.payload).mealAnalysis
        ?.analysisStatus;
      if (status == null) {
        continue;
      }

      const day = this.toDateString(record.occurredAt);
      const dayStatuses = statusByDay.get(day) ?? new Set<MealAnalysisStatus>();
      dayStatuses.add(status);
      statusByDay.set(day, dayStatuses);
    }

    const series: number[] = [];
    let analyzedDays = 0;
    let analyzingDays = 0;
    let failedDays = 0;

    for (const date of this.eachDay(startDate, endDate)) {
      const day = this.toDateString(date);
      const statuses = statusByDay.get(day) ?? new Set<MealAnalysisStatus>();

      if (statuses.has('analyzed')) {
        series.push(1);
        analyzedDays += 1;
      } else {
        series.push(0);
        if (statuses.has('analyzing')) {
          analyzingDays += 1;
        } else if (statuses.has('analysis_failed')) {
          failedDays += 1;
        }
      }
    }

    return {
      series,
      breakdown: {
        analyzedDays,
        analyzingDays,
        failedDays,
      },
    };
  }

  private eachDay(startDate: Date, endDate: Date): Date[] {
    const days: Date[] = [];
    const endTime = endDate.getTime();
    for (
      let cursor = startDate.getTime();
      cursor <= endTime;
      cursor += DAY_MS
    ) {
      days.push(new Date(cursor));
    }
    return days;
  }

  /**
   * Rejects a malformed dashboard query with the registered validation detail.
   *
   * `direction` is logged, never sent: an explicit `detail` overrides the
   * problem registry's translated copy, so the previous English sentences
   * bypassed the registry for every language.
   */
  private validationFailed(direction: ReportQueryReason): never {
    this.logger.warn(`Report dashboard query rejected (${direction})`);
    throw new DomainFailureException(
      createDomainFailure({
        kind: 'validation',
        code: 'VALIDATION_FAILED',
      }),
    );
  }

  private todayUtc(): Date {
    return parseDateOnly(formatDateOnly(now()));
  }

  private toDateString(date: Date): string {
    return formatDateOnly(date);
  }

  private resolveEndDate(
    range: ReportDashboardFacts['range'],
    query: ReportDashboardQuery,
  ): Date {
    if (range === REPORT_RANGE_CUSTOM) {
      if (!query.endDate) {
        this.validationFailed(REPORT_QUERY_REASON.CUSTOM_RANGE_END_REQUIRED);
      }
      const customEndDate = parseDateOnly(query.endDate);
      if (customEndDate > this.todayUtc()) {
        this.validationFailed(REPORT_QUERY_REASON.CUSTOM_RANGE_END_IN_FUTURE);
      }
      return customEndDate;
    }
    return this.todayUtc();
  }

  private resolveStartDate(
    endDate: Date,
    range: ReportDashboardFacts['range'],
    query: ReportDashboardQuery,
  ): Date {
    if (range === REPORT_RANGE_CUSTOM) {
      if (!query.startDate) {
        this.validationFailed(REPORT_QUERY_REASON.CUSTOM_RANGE_START_REQUIRED);
      }
      const startDate = parseDateOnly(query.startDate);
      if (startDate > endDate) {
        this.validationFailed(REPORT_QUERY_REASON.CUSTOM_RANGE_START_AFTER_END);
      }
      return startDate;
    }

    const startDate = new Date(endDate);
    const days = range === REPORT_RANGE_LAST_30_DAYS ? 30 : 7;
    startDate.setUTCDate(startDate.getUTCDate() - (days - 1));
    return startDate;
  }
}
