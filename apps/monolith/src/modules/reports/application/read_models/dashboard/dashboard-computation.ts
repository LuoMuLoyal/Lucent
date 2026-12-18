import { Injectable } from '@nestjs/common';
import { formatDateOnly } from '../../../../../common/index.js';
import type { ObservedMetric } from '../../../../../common/index.js';
import type {
  ReportEvidenceRefDto,
  ReportMetricDto,
  ReportObservedMetricDto,
  ReportTrendDto,
  ReportTrendPresenceDto,
} from '../../../application/read_models/dashboard/report-dashboard-response.js';
import type {
  MetricDirection,
  MetricStatus,
  ObservedMedicationMetric,
  ReportDashboardComputed,
  ReportDashboardFacts,
  ReportInsightDay,
} from './metrics.types.js';
import { ReportsPresenterService } from './dashboard-presenter.js';

type TrendKind =
  'medication' | 'water' | 'sleep' | 'mood' | 'symptom' | 'meal' | 'activity';
type NewDimensionKind = 'mood' | 'symptom' | 'meal' | 'activity';
type TrendSource = 'manual' | 'health_platform' | 'reminder_plan' | 'derived';
type Coverage = 'sufficient' | 'partial' | 'none';

const DAY_MS = 86_400_000;

/** Trend data-source mapping per metric kind, table-driven for testability. */
const TREND_SOURCES: Record<TrendKind, TrendSource[]> = {
  medication: ['reminder_plan'],
  water: ['manual'],
  sleep: ['manual'],
  mood: ['manual'],
  symptom: ['manual'],
  meal: ['manual'],
  activity: ['manual'],
};

const DIMENSION_UNITS: Record<NewDimensionKind, string> = {
  mood: '/5',
  symptom: '/3',
  meal: ' meals',
  activity: ' times',
};

/** Thresholds used for generic dimension status classification. */
const MOOD_GOOD_AVERAGE = 4;
const MOOD_STABLE_AVERAGE = 3;
const SYMPTOM_GOOD_AVERAGE = 1;
const SYMPTOM_STABLE_AVERAGE = 2;
const MEAL_GOOD_AVERAGE = 2;
const MEAL_STABLE_AVERAGE = 1;
const ACTIVITY_GOOD_AVERAGE = 1;
const ACTIVITY_STABLE_AVERAGE = 0.5;

@Injectable()
export class ReportsComputationService {
  constructor(private readonly presenter: ReportsPresenterService) {}

  compute(
    facts: ReportDashboardFacts,
    locale: string,
  ): ReportDashboardComputed {
    const medicationSeries = facts.medicationSeries;
    const waterSeries = this.buildPublicWaterSeries(facts);
    const sleepSeries = facts.sleepSeries;
    const moodSeries = this.scalarSeries(
      facts.moodSeries,
      facts.observedMoodSeries,
    );
    const symptomSeries = this.scalarSeries(
      facts.symptomSeries,
      facts.observedSymptomSeries,
    );
    const mealSeries = this.scalarSeries(
      facts.mealSeries,
      facts.observedMealSeries,
    );
    const activitySeries = this.scalarSeries(
      facts.activitySeries,
      facts.observedActivitySeries,
    );

    const medicationMetric = this.buildMedicationMetric(
      medicationSeries,
      facts.observedMedicationSeries,
      facts.startDate,
      facts.endDate,
    );
    const waterMetric = this.buildWaterMetric(
      waterSeries,
      facts.observedWaterSeries,
      facts.startDate,
      facts.endDate,
    );
    const sleepMetric = this.buildSleepMetric(
      sleepSeries,
      facts.observedSleepSeries,
      facts.startDate,
      facts.endDate,
    );
    const moodMetric = this.buildDimensionMetric(
      'mood',
      moodSeries,
      facts.observedMoodSeries,
      facts.startDate,
      facts.endDate,
    );
    const symptomMetric = this.buildDimensionMetric(
      'symptom',
      symptomSeries,
      facts.observedSymptomSeries,
      facts.startDate,
      facts.endDate,
    );
    const mealMetric = this.buildDimensionMetric(
      'meal',
      mealSeries,
      facts.observedMealSeries,
      facts.startDate,
      facts.endDate,
    );
    const activityMetric = this.buildDimensionMetric(
      'activity',
      activitySeries,
      facts.observedActivitySeries,
      facts.startDate,
      facts.endDate,
    );
    const metrics = [
      medicationMetric,
      waterMetric,
      sleepMetric,
      moodMetric,
      symptomMetric,
      mealMetric,
      activityMetric,
    ];

    const medicationTrend = this.buildTrend(
      'medication',
      '%',
      medicationMetric.value,
      medicationSeries,
      facts.observedMedicationSeries,
      facts.startDate,
      facts.endDate,
    );
    const waterTrend = this.buildTrend(
      'water',
      'L',
      waterMetric.value,
      waterSeries,
      facts.observedWaterSeries,
      facts.startDate,
      facts.endDate,
    );
    const sleepTrend = this.buildTrend(
      'sleep',
      'h',
      sleepMetric.value,
      sleepSeries,
      facts.observedSleepSeries,
      facts.startDate,
      facts.endDate,
    );
    const moodTrend = this.buildTrend(
      'mood',
      DIMENSION_UNITS.mood,
      moodMetric.value,
      moodSeries,
      facts.observedMoodSeries,
      facts.startDate,
      facts.endDate,
    );
    const symptomTrend = this.buildTrend(
      'symptom',
      DIMENSION_UNITS.symptom,
      symptomMetric.value,
      symptomSeries,
      facts.observedSymptomSeries,
      facts.startDate,
      facts.endDate,
    );
    const mealTrend = this.buildTrend(
      'meal',
      DIMENSION_UNITS.meal,
      mealMetric.value,
      mealSeries,
      facts.observedMealSeries,
      facts.startDate,
      facts.endDate,
    );
    const activityTrend = this.buildTrend(
      'activity',
      DIMENSION_UNITS.activity,
      activityMetric.value,
      activitySeries,
      facts.observedActivitySeries,
      facts.startDate,
      facts.endDate,
    );

    const insightDays = {
      medication: this.buildInsightDays(
        'medication',
        facts.observedMedicationSeries,
        medicationSeries,
        facts.recordIdsByDate?.['medication'],
        facts.startDate,
      ),
      water: this.buildInsightDays(
        'water',
        facts.observedWaterSeries,
        waterSeries,
        facts.recordIdsByDate?.['water'],
        facts.startDate,
      ),
      sleep: this.buildInsightDays(
        'sleep',
        facts.observedSleepSeries,
        sleepSeries,
        facts.recordIdsByDate?.['sleep'],
        facts.startDate,
      ),
    };

    return {
      metrics,
      trends: [
        medicationTrend,
        waterTrend,
        sleepTrend,
        moodTrend,
        symptomTrend,
        mealTrend,
        activityTrend,
      ],
      findings: this.presenter.buildFindings(
        {
          range: facts.range,
          medicationSeries,
          waterSeries,
          sleepStatus: sleepMetric.status,
          medicationDays: insightDays.medication,
          waterDays: insightDays.water,
          sleepDays: insightDays.sleep,
        },
        locale,
      ),
      patterns: this.presenter.buildPatterns(
        {
          range: facts.range,
          medicationSeries,
          waterSeries,
          sleepSeries,
          medicationDays: insightDays.medication,
          waterDays: insightDays.water,
          sleepDays: insightDays.sleep,
        },
        locale,
      ),
    };
  }

  private scalarSeries(
    series: number[] | undefined,
    observed: ObservedMetric<number>[] | undefined,
  ): number[] {
    if (series != null) return series;
    return observed?.map((metric) => metric.value ?? 0) ?? [];
  }

  private buildMedicationMetric(
    series: number[],
    observedSeries: ObservedMedicationMetric[] | undefined,
    startDate: Date,
    endDate: Date,
  ): ReportMetricDto {
    const values =
      observedSeries == null
        ? series.filter((value) => value > 0)
        : observedSeries.flatMap((metric) =>
            metric.state === 'observed' && metric.value != null
              ? [metric.value]
              : [],
          );
    const observedMetric =
      observedSeries == null
        ? undefined
        : this.buildObservedMetricSummary(
            'medication',
            observedSeries,
            values,
            startDate,
            endDate,
          );
    if (values.length === 0) {
      return {
        kind: 'medication',
        value: '--',
        unit: '%',
        status: 'insufficient_data',
        delta: '--',
        direction: 'flat',
        sparkline: series,
        ...(observedMetric == null ? {} : { observedMetric }),
      };
    }

    const average = Math.round(
      values.reduce((sum, value) => sum + value, 0) / values.length,
    );
    const status: MetricStatus =
      average >= 85 ? 'good' : average >= 60 ? 'stable' : 'needs_attention';

    return {
      kind: 'medication',
      value: String(average),
      unit: '%',
      status,
      delta: this.deltaPercent(series[0] ?? average, average),
      direction: this.compareDirection(series[0] ?? average, average),
      sparkline: series,
      ...(observedMetric == null ? {} : { observedMetric }),
    };
  }

  private buildWaterMetric(
    series: number[],
    observedSeries: ObservedMetric<number>[] | undefined,
    startDate: Date,
    endDate: Date,
  ): ReportMetricDto {
    const values =
      observedSeries == null
        ? series
        : observedSeries
            .filter(
              (metric) =>
                metric.state === 'observed' &&
                metric.coverage === 'sufficient' &&
                metric.value != null,
            )
            .flatMap((metric) =>
              metric.value == null ? [] : [metric.value / 1000],
            );
    const observedMetric =
      observedSeries == null
        ? undefined
        : this.buildObservedMetricSummary(
            'water',
            observedSeries,
            values,
            startDate,
            endDate,
          );

    if (values.length === 0) {
      return {
        kind: 'water',
        value: '--',
        unit: 'L',
        status: 'insufficient_data',
        delta: '--',
        direction: 'flat',
        sparkline: series,
        ...(observedMetric == null ? {} : { observedMetric }),
      };
    }

    const average =
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const roundedAverage = Number(average.toFixed(1));
    const status: MetricStatus =
      roundedAverage >= 1.8
        ? 'good'
        : roundedAverage >= 1.2
          ? 'stable'
          : 'needs_attention';

    return {
      kind: 'water',
      value: roundedAverage.toFixed(1),
      unit: 'L',
      status,
      delta: this.deltaNumber(values[0] ?? roundedAverage, roundedAverage, 1),
      direction: this.compareDirection(
        values[0] ?? roundedAverage,
        roundedAverage,
      ),
      sparkline: series,
      ...(observedMetric == null ? {} : { observedMetric }),
    };
  }

  private buildPublicWaterSeries(facts: ReportDashboardFacts): number[] {
    if (facts.observedWaterSeries == null) {
      return facts.waterSeries;
    }

    return facts.observedWaterSeries
      .filter(
        (metric) =>
          metric.state === 'observed' &&
          metric.coverage === 'sufficient' &&
          metric.value != null,
      )
      .flatMap((metric) =>
        metric.value == null ? [] : [Number((metric.value / 1000).toFixed(2))],
      );
  }

  private buildSleepMetric(
    series: number[],
    observedSeries: ObservedMetric<number>[] | undefined,
    startDate: Date,
    endDate: Date,
  ): ReportMetricDto {
    const values =
      observedSeries == null
        ? series.filter((value) => value > 0)
        : observedSeries.flatMap((metric) =>
            metric.state === 'observed' && metric.value != null
              ? [metric.value]
              : [],
          );
    const observedMetric =
      observedSeries == null
        ? undefined
        : this.buildObservedMetricSummary(
            'sleep',
            observedSeries,
            values,
            startDate,
            endDate,
          );
    if (values.length === 0) {
      return {
        kind: 'sleep',
        value: '--',
        unit: 'h',
        status: 'insufficient_data',
        delta: '--',
        direction: 'flat',
        sparkline: series,
        ...(observedMetric == null ? {} : { observedMetric }),
      };
    }

    const average =
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const roundedAverage = Number(average.toFixed(1));
    const status: MetricStatus =
      roundedAverage >= 7
        ? 'good'
        : roundedAverage >= 5
          ? 'stable'
          : 'needs_attention';
    const firstValue =
      observedSeries == null
        ? (series[0] ?? roundedAverage)
        : (values[0] ?? roundedAverage);

    return {
      kind: 'sleep',
      value: roundedAverage.toFixed(1),
      unit: 'h',
      status,
      delta: this.deltaNumber(firstValue, roundedAverage, 1),
      direction: this.compareDirection(firstValue, roundedAverage),
      sparkline: series,
      ...(observedMetric == null ? {} : { observedMetric }),
    };
  }

  private buildDimensionMetric(
    kind: NewDimensionKind,
    series: number[],
    observedSeries: ObservedMetric<number>[] | undefined,
    startDate: Date,
    endDate: Date,
  ): ReportMetricDto {
    const values =
      observedSeries == null
        ? series.filter((value) => value > 0)
        : observedSeries.flatMap((metric) =>
            metric.state === 'observed' && metric.value != null
              ? [metric.value]
              : [],
          );
    const observedMetric =
      observedSeries == null
        ? undefined
        : this.buildObservedMetricSummary(
            kind,
            observedSeries,
            values,
            startDate,
            endDate,
          );
    const unit = DIMENSION_UNITS[kind];
    if (values.length === 0) {
      return {
        kind,
        value: '--',
        unit,
        status: 'insufficient_data',
        delta: '--',
        direction: 'flat',
        sparkline: series,
        ...(observedMetric == null ? {} : { observedMetric }),
      };
    }

    const average =
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const roundedAverage = Number(average.toFixed(1));
    const firstValue = values[0] ?? roundedAverage;

    return {
      kind,
      value: roundedAverage.toFixed(1),
      unit,
      status: this.classifyDimensionStatus(kind, roundedAverage),
      delta: this.deltaNumber(firstValue, roundedAverage, 1),
      direction: this.compareDirection(firstValue, roundedAverage),
      sparkline: series,
      ...(observedMetric == null ? {} : { observedMetric }),
    };
  }

  private classifyDimensionStatus(
    kind: NewDimensionKind,
    average: number,
  ): MetricStatus {
    switch (kind) {
      case 'mood':
        if (average >= MOOD_GOOD_AVERAGE) return 'good';
        if (average >= MOOD_STABLE_AVERAGE) return 'stable';
        return 'needs_attention';
      case 'symptom':
        if (average <= SYMPTOM_GOOD_AVERAGE) return 'good';
        if (average <= SYMPTOM_STABLE_AVERAGE) return 'stable';
        return 'needs_attention';
      case 'meal':
        if (average >= MEAL_GOOD_AVERAGE) return 'good';
        if (average >= MEAL_STABLE_AVERAGE) return 'stable';
        return 'needs_attention';
      case 'activity':
        if (average >= ACTIVITY_GOOD_AVERAGE) return 'good';
        if (average >= ACTIVITY_STABLE_AVERAGE) return 'stable';
        return 'needs_attention';
    }
  }

  /**
   * Builds a trend DTO with observed-only values, per-day presence and an
   * optional observedMetric summary.
   *
   * When `observedSeries` is available, values are extracted from observed
   * days only (unknown days are omitted, not zero-filled) and presence keeps
   * every window day so gaps stay locatable. When it is not, the scalar series
   * is used as-is (legacy fallback) and presence is `value > 0`.
   */
  private buildTrend(
    kind: TrendKind,
    unit: string,
    currentValue: string,
    scalarSeries: number[],
    observedSeries:
      ObservedMetric<number>[] | ObservedMedicationMetric[] | undefined,
    windowStart: Date,
    windowEnd: Date,
  ): ReportTrendDto {
    if (observedSeries == null) {
      return {
        kind,
        unit,
        currentValue,
        values: scalarSeries,
        presence: this.buildFallbackPresence(scalarSeries, windowStart),
      };
    }

    const observedValues = observedSeries.flatMap((m) => {
      if (m.state !== 'observed' || m.value == null) return [];
      return [this.toTrendValue(kind, m.value)];
    });
    const observedMetric = this.buildObservedMetricSummary(
      kind,
      observedSeries,
      observedValues,
      windowStart,
      windowEnd,
    );
    const presence: ReportTrendPresenceDto[] = observedSeries.map(
      (metric, index) => ({
        date: this.metricDate(metric.windowStart, windowStart, index),
        recorded: metric.state === 'observed' && metric.value != null,
      }),
    );

    return {
      kind,
      unit,
      currentValue,
      values: observedValues,
      presence,
      observedMetric,
    };
  }

  private buildObservedMetricSummary(
    kind: TrendKind,
    observedSeries: ObservedMetric<number>[],
    values: number[],
    windowStart: Date,
    windowEnd: Date,
  ): ReportObservedMetricDto {
    const observedCount = values.length;
    const expectedCount = observedSeries.length;

    return {
      value:
        values.length > 0
          ? values.reduce((a, b) => a + b, 0) / values.length
          : null,
      state: observedCount > 0 ? 'observed' : 'unknown',
      coverage: this.classifyCoverage(observedCount, expectedCount),
      sources: TREND_SOURCES[kind],
      observedCount,
      expectedCount,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
    };
  }

  private toTrendValue(kind: TrendKind, value: number): number {
    return kind === 'water' ? Number((value / 1000).toFixed(2)) : value;
  }

  private buildFallbackPresence(
    scalarSeries: number[],
    windowStart: Date,
  ): ReportTrendPresenceDto[] {
    return scalarSeries.map((value, index) => ({
      date: formatDateOnly(new Date(windowStart.getTime() + index * DAY_MS)),
      recorded: value > 0,
    }));
  }

  private metricDate(
    windowStartIso: string,
    fallbackWindowStart: Date,
    index: number,
  ): string {
    const parsed = new Date(windowStartIso);
    if (!Number.isNaN(parsed.getTime())) {
      return formatDateOnly(parsed);
    }
    return formatDateOnly(
      new Date(fallbackWindowStart.getTime() + index * DAY_MS),
    );
  }

  private buildInsightDays(
    kind: TrendKind,
    observedSeries:
      ObservedMetric<number>[] | ObservedMedicationMetric[] | undefined,
    scalarSeries: number[],
    recordIdsByDate: Record<string, string[]> | undefined,
    windowStart: Date,
  ): ReportInsightDay[] {
    const dayCount = observedSeries?.length ?? scalarSeries.length;
    const days: ReportInsightDay[] = [];

    for (let index = 0; index < dayCount; index += 1) {
      const observed = observedSeries?.[index];
      const date =
        observed == null
          ? formatDateOnly(new Date(windowStart.getTime() + index * DAY_MS))
          : this.metricDate(observed.windowStart, windowStart, index);
      const scalarValue = scalarSeries[index];
      const value =
        observed == null
          ? scalarValue != null && scalarValue > 0
            ? scalarValue
            : null
          : observed.state === 'observed' && observed.value != null
            ? this.toTrendValue(kind, observed.value)
            : null;
      const recordIds = recordIdsByDate?.[date] ?? [];
      const evidence: ReportEvidenceRefDto[] =
        recordIds.length > 0
          ? recordIds.map((recordId) => ({ kind, date, recordId }))
          : value != null
            ? [{ kind, date, recordId: null }]
            : [];
      days.push({ date, value, evidence });
    }

    return days;
  }

  private classifyCoverage(observed: number, expected: number): Coverage {
    if (observed === 0) return 'none';
    if (observed === expected) return 'sufficient';
    return 'partial';
  }

  private compareDirection(
    firstValue: number,
    currentValue: number,
  ): MetricDirection {
    const delta = currentValue - firstValue;
    if (Math.abs(delta) < 0.01) {
      return 'flat';
    }
    return delta > 0 ? 'up' : 'down';
  }

  private deltaPercent(firstValue: number, currentValue: number): string {
    if (firstValue <= 0) {
      return '--';
    }
    const delta = Math.round(currentValue - firstValue);
    const sign = delta >= 0 ? '+' : '';
    return `${sign}${String(delta)}%`;
  }

  private deltaNumber(
    firstValue: number,
    currentValue: number,
    fractionDigits: number,
  ): string {
    const delta = Number((currentValue - firstValue).toFixed(fractionDigits));
    // No sign for "no change": "+0.0" reads as a small increase, while the
    // value itself is exactly zero movement.
    const sign = delta > 0 ? '+' : '';
    return sign + delta.toFixed(fractionDigits);
  }
}
