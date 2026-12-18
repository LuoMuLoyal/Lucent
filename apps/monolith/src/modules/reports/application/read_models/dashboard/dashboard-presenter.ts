import { Injectable } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import type {
  ReportEvidenceRefDto,
  ReportFindingDto,
  ReportPatternDto,
} from '../../../application/read_models/dashboard/report-dashboard-response.js';

import type { ReportRange } from './report-range.js';
import type { MetricStatus, ReportInsightDay } from './metrics.types.js';
import {
  REPORT_FINDING_IDS,
  REPORT_PATTERN_IDS,
} from '../../../domain/dashboard/insight-feedback.js';

/**
 * 稳定标识：findings 由固定规则生成，每条规则一个 id。
 *
 * 取值与 `reports-dashboard.findings.<id>_title/_body` 的 i18n key 后缀同源，
 * 但两者是独立的东西：id 是**跨语言稳定**的引用键（进 API 契约、进生成式 UI
 * 的 `findingId`），i18n 后缀是实现细节。命名相同只为让「规则 ↔ 文案」一眼
 * 对得上；改文案 key 时不要顺手改这里的 id，那是契约变更。
 *
 * 不能拿 `kind` 当 id：多条规则共用同一个 kind，kind 无法唯一标识一条 finding。
 */
const FINDING_IDS = REPORT_FINDING_IDS;
const PATTERN_IDS = REPORT_PATTERN_IDS;

const MAX_EVIDENCE_REFERENCES = 20;

@Injectable()
export class ReportsPresenterService {
  // ── Findings thresholds ──

  /** Daily water intake (L) below this is considered "low" for a day. */
  private static readonly LOW_WATER_THRESHOLD_LITERS = 1.5;
  /** Minimum number of low-hydration days (within the range) to trigger a "hydration low" finding. */
  private static readonly HYDRATION_LOW_DAYS_THRESHOLD = 4;
  /** Medication adherence % at or above this is considered "strong" for a day. */
  private static readonly MEDICATION_STRONG_ADHERENCE_PERCENT = 80;
  /** Minimum number of strong-adherence days (within the range) to trigger a "medication stable" finding. */
  private static readonly MEDICATION_STRONG_DAYS_THRESHOLD = 5;

  // ── Pattern thresholds ──

  /** Minimum number of days with water >= 1.5 L to show a "stable" hydration pattern. */
  private static readonly HYDRATION_STABLE_DAYS_THRESHOLD = 4;
  /** Water intake (L) at or above this counts toward the "stable" hydration day count. */
  private static readonly HYDRATION_STABLE_LITERS = 1.5;

  // ── Sleep pattern thresholds ──

  /** Average sleep hours at or above this is rated "good". */
  private static readonly SLEEP_GOOD_HOURS = 7;
  /** Average sleep hours at or above this (but below good) is rated "stable". */
  private static readonly SLEEP_STABLE_HOURS = 5;

  constructor(private readonly i18n: I18nService) {}

  buildFindings(
    input: {
      range: ReportRange;
      medicationSeries: number[];
      waterSeries: number[];
      sleepStatus: MetricStatus;
      medicationDays?: ReportInsightDay[] | undefined;
      waterDays?: ReportInsightDay[] | undefined;
      sleepDays?: ReportInsightDay[] | undefined;
    },
    locale: string,
  ): ReportFindingDto[] {
    const findings: ReportFindingDto[] = [];

    const waterRecords = input.waterSeries;
    const lowWaterDays = input.waterSeries.filter(
      (value) => value < ReportsPresenterService.LOW_WATER_THRESHOLD_LITERS,
    ).length;
    if (
      waterRecords.length > 0 &&
      lowWaterDays >= ReportsPresenterService.HYDRATION_LOW_DAYS_THRESHOLD
    ) {
      findings.push({
        id: FINDING_IDS.hydrationLow,
        kind: 'hydration',
        title: this.i18n.t('reports-dashboard.findings.hydration_low_title', {
          lang: locale,
        }),
        body: this.i18n.t('reports-dashboard.findings.hydration_low_body', {
          lang: locale,
          args: {
            lowWaterDays: String(lowWaterDays),
            dayCount: String(waterRecords.length),
          },
        }),
        evidence: this.collectEvidence(
          input.waterDays,
          (day) =>
            day.value != null &&
            day.value < ReportsPresenterService.LOW_WATER_THRESHOLD_LITERS,
        ),
        feedback: null,
      });
    }

    const medicationRecords = input.medicationSeries.filter(
      (value) => value > 0,
    );
    const medicationStrongDays = input.medicationSeries.filter(
      (value) =>
        value >= ReportsPresenterService.MEDICATION_STRONG_ADHERENCE_PERCENT,
    ).length;
    if (
      medicationRecords.length > 0 &&
      medicationStrongDays >=
        ReportsPresenterService.MEDICATION_STRONG_DAYS_THRESHOLD
    ) {
      findings.push({
        id: FINDING_IDS.medicationStable,
        kind: 'medication',
        title: this.i18n.t(
          'reports-dashboard.findings.medication_stable_title',
          { lang: locale },
        ),
        body: this.i18n.t('reports-dashboard.findings.medication_stable_body', {
          lang: locale,
          args: {
            strongDays: String(medicationStrongDays),
            dayCount: String(medicationRecords.length),
          },
        }),
        evidence: this.collectEvidence(
          input.medicationDays,
          (day) =>
            day.value != null &&
            day.value >=
              ReportsPresenterService.MEDICATION_STRONG_ADHERENCE_PERCENT,
        ),
        feedback: null,
      });
    }

    if (input.sleepStatus === 'insufficient_data') {
      findings.push({
        id: FINDING_IDS.sleepInsufficient,
        kind: 'sleep',
        title: this.i18n.t(
          'reports-dashboard.findings.sleep_insufficient_title',
          { lang: locale },
        ),
        body: this.i18n.t(
          'reports-dashboard.findings.sleep_insufficient_body',
          { lang: locale },
        ),
        evidence: this.collectEvidence(input.sleepDays),
        feedback: null,
      });
    }

    return findings.slice(0, 3);
  }

  buildPatterns(
    input: {
      range: ReportRange;
      medicationSeries: number[];
      waterSeries: number[];
      sleepSeries: number[];
      medicationDays?: ReportInsightDay[] | undefined;
      waterDays?: ReportInsightDay[] | undefined;
      sleepDays?: ReportInsightDay[] | undefined;
    },
    locale: string,
  ): ReportPatternDto[] {
    const medicationActive = input.medicationSeries.some((value) => value > 0);
    const waterObservedDays = input.waterSeries;
    const waterGood =
      waterObservedDays.filter(
        (value) => value >= ReportsPresenterService.HYDRATION_STABLE_LITERS,
      ).length >= ReportsPresenterService.HYDRATION_STABLE_DAYS_THRESHOLD;
    const waterStatus: MetricStatus =
      waterObservedDays.length === 0
        ? 'insufficient_data'
        : waterGood
          ? 'stable'
          : 'needs_attention';

    return [
      {
        id: PATTERN_IDS.medicationAdherence,
        kind: 'medication',
        title: this.i18n.t('reports-dashboard.patterns.medication_title', {
          lang: locale,
        }),
        status: medicationActive ? 'good' : 'insufficient_data',
        body: medicationActive
          ? this.i18n.t('reports-dashboard.patterns.medication_body_good', {
              lang: locale,
            })
          : this.i18n.t(
              'reports-dashboard.patterns.medication_body_insufficient',
              { lang: locale },
            ),
        sparkline: input.medicationSeries,
        evidence: this.collectEvidence(
          input.medicationDays,
          (day) => day.value != null,
        ),
        feedback: null,
      },
      {
        id: PATTERN_IDS.hydrationTrend,
        kind: 'hydration',
        title: this.i18n.t('reports-dashboard.patterns.hydration_title', {
          lang: locale,
        }),
        status: waterStatus,
        body:
          waterStatus === 'insufficient_data'
            ? this.i18n.t(
                'reports-dashboard.patterns.hydration_body_insufficient',
                { lang: locale },
              )
            : waterGood
              ? this.i18n.t(
                  'reports-dashboard.patterns.hydration_body_stable',
                  {
                    lang: locale,
                    args: {
                      dayCount: String(this.dayCount(input.range)),
                    },
                  },
                )
              : this.i18n.t(
                  'reports-dashboard.patterns.hydration_body_attention',
                  {
                    lang: locale,
                    args: {
                      dayCount: String(this.dayCount(input.range)),
                    },
                  },
                ),
        sparkline: input.waterSeries,
        evidence: this.collectEvidence(
          input.waterDays,
          (day) => day.value != null,
        ),
        feedback: null,
      },
      {
        id: PATTERN_IDS.sleepTrend,
        kind: 'sleep',
        title: this.i18n.t('reports-dashboard.patterns.sleep_title', {
          lang: locale,
        }),
        status: this.sleepPatternStatus(input.sleepSeries),
        body: this.buildSleepPatternBody(
          input.sleepSeries,
          input.range,
          locale,
        ),
        sparkline: input.sleepSeries,
        evidence: this.collectEvidence(input.sleepDays),
        feedback: null,
      },
    ];
  }

  private collectEvidence(
    days: ReportInsightDay[] | undefined,
    predicate?: (day: ReportInsightDay) => boolean,
  ): ReportEvidenceRefDto[] {
    if (days == null) return [];
    const seen = new Set<string>();
    const evidence: ReportEvidenceRefDto[] = [];
    for (const day of days) {
      if (predicate != null && !predicate(day)) continue;
      for (const ref of day.evidence) {
        const key = `${ref.kind}|${ref.date}|${ref.recordId ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        evidence.push(ref);
        if (evidence.length >= MAX_EVIDENCE_REFERENCES) {
          return evidence;
        }
      }
    }
    return evidence;
  }

  private sleepPatternStatus(sleepSeries: number[]): MetricStatus {
    const nonZeroDays = sleepSeries.filter((value) => value > 0);
    if (nonZeroDays.length === 0) return 'insufficient_data';
    const avg = nonZeroDays.reduce((sum, v) => sum + v, 0) / nonZeroDays.length;
    if (avg >= ReportsPresenterService.SLEEP_GOOD_HOURS) return 'good';
    if (avg >= ReportsPresenterService.SLEEP_STABLE_HOURS) return 'stable';
    return 'needs_attention';
  }

  private buildSleepPatternBody(
    sleepSeries: number[],
    range: ReportRange,
    locale: string,
  ): string {
    const status = this.sleepPatternStatus(sleepSeries);
    if (status === 'insufficient_data') {
      return this.i18n.t('reports-dashboard.patterns.sleep_body_insufficient', {
        lang: locale,
      });
    }
    const nonZeroDays = sleepSeries.filter((v) => v > 0);
    const avg = (
      nonZeroDays.reduce((sum, v) => sum + v, 0) / nonZeroDays.length
    ).toFixed(1);
    const bodyKey = `reports-dashboard.patterns.sleep_body_${status}`;
    return this.i18n.t(bodyKey, {
      lang: locale,
      args: {
        avgHours: avg,
        dayCount: String(this.dayCount(range)),
      },
    });
  }

  private dayCount(range: ReportRange): number {
    return range === 'last_30_days' ? 30 : 7;
  }
}
