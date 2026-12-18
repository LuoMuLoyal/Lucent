import type {
  ReportDashboardDataDto,
  ReportEvidenceRefDto,
  ReportMetricDto,
  ReportPatternDto,
  ReportTrendDto,
} from '../../../application/read_models/dashboard/report-dashboard-response.js';
import type { ReportRange } from './report-range.js';
import type { ObservedMetric } from '../../../../../common/index.js';

export type { ReportEvidenceRefDto as ReportEvidenceRef };

export type MetricStatus =
  'good' | 'stable' | 'needs_attention' | 'insufficient_data';

export type MetricDirection = 'up' | 'down' | 'flat';

export type ObservedMedicationMetric = ObservedMetric<number> & {
  takenCount: number;
  skippedCount: number;
  unconfirmedCount: number;
  overdueUnconfirmedCount: number;
};

export interface ReportDashboardFacts {
  range: ReportRange;
  startDate: Date;
  endDate: Date;
  generatedAt: string;
  digestEnabled: boolean;
  medicationSeries: number[];
  waterSeries: number[];
  sleepSeries: number[];
  /** New sparse metric projections; scalar series remain for compatibility. */
  observedMedicationSeries?: ObservedMedicationMetric[];
  observedWaterSeries?: ObservedMetric<number>[];
  observedSleepSeries?: ObservedMetric<number>[];
  /** Additional daily dimensions (display-unit scalar compatibility series). */
  moodSeries?: number[];
  symptomSeries?: number[];
  mealSeries?: number[];
  activitySeries?: number[];
  observedMoodSeries?: ObservedMetric<number>[];
  observedSymptomSeries?: ObservedMetric<number>[];
  observedMealSeries?: ObservedMetric<number>[];
  observedActivitySeries?: ObservedMetric<number>[];
  /**
   * Daily record ids backing each dimension's observations, keyed by
   * `YYYY-MM-DD`. Used only to build auditable evidence references; missing
   * entries fall back to date-only references for observed days.
   */
  recordIdsByDate?: Partial<Record<string, Record<string, string[]>>>;
  mealEstimateSeries: number[];
  mealEstimateTrackedDays: number;
  mealEstimateBreakdown: {
    analyzedDays: number;
    analyzingDays: number;
    failedDays: number;
  };
}

/** One day of one dimension, with the evidence references that back it. */
export interface ReportInsightDay {
  date: string;
  /** Display-unit observed value, or null when that day was not observed. */
  value: number | null;
  evidence: ReportEvidenceRefDto[];
}

export interface ReportDashboardComputed {
  metrics: ReportMetricDto[];
  trends: ReportTrendDto[];
  findings: ReportDashboardDataDto['findings'];
  patterns: ReportPatternDto[];
}
