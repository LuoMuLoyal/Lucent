import { z } from 'zod';
import { REPORT_SUPPORTED_RANGES } from '../../../application/read_models/dashboard/report-dashboard-query.js';

/**
 * Report dashboard response schemas.
 *
 * Each schema replaces the former `@ApiProperty` response class of the same
 * name (minus the `Schema` suffix). Metric/trend items that carry a legacy
 * flat `value`/`status` surface keep those fields for backward compatibility;
 * the source-backed `observedMetric` block is the primary read model.
 */

/** Replaces `ReportObservedMetricDto`. */
export const reportObservedMetricSchema = z.object({
  value: z.number().nullable(),
  state: z
    .enum(['observed', 'unknown'])
    .describe(
      'Whether at least one observation exists. See coverage for the proportion of observed vs expected days.',
    ),
  coverage: z.enum(['sufficient', 'partial', 'none']),
  sources: z.array(
    z.enum(['manual', 'health_platform', 'reminder_plan', 'derived']),
  ),
  observedCount: z.number(),
  expectedCount: z.number().nullable(),
  windowStart: z.string(),
  windowEnd: z.string(),
});

/** Strongly typed observed-metric block of a dashboard item. */
export type ReportObservedMetricDto = z.infer<
  typeof reportObservedMetricSchema
>;

/** Dimension of one evidence reference. */
export const reportEvidenceKindSchema = z.enum([
  'medication',
  'water',
  'sleep',
  'mood',
  'symptom',
  'meal',
  'activity',
]);

/** One auditable evidence reference (daily record id and/or calendar date). */
export const reportEvidenceRefSchema = z.object({
  kind: reportEvidenceKindSchema.describe(
    'Tracked dimension the evidence belongs to.',
  ),
  date: z
    .string()
    .describe('Calendar date of the observation in YYYY-MM-DD format.'),
  recordId: z
    .string()
    .nullable()
    .describe(
      'Daily record id when the evidence comes from a daily record; null for plan-derived evidence such as dose slots.',
    ),
});

/** Strongly typed evidence reference of a finding or pattern. */
export type ReportEvidenceRefDto = z.infer<typeof reportEvidenceRefSchema>;

/** Feedback choices available on dashboard findings and patterns. */
export const reportInsightFeedbackSchema = z.enum(['useful', 'not_applicable']);

/** Strongly typed feedback value of a finding or pattern. */
export type ReportInsightFeedbackDto = z.infer<
  typeof reportInsightFeedbackSchema
>;

/** One day in a trend window. */
export const reportTrendPresenceSchema = z.object({
  date: z.string().describe('Calendar date of the day in YYYY-MM-DD format.'),
  recorded: z
    .boolean()
    .describe(
      'Whether that day has an observation backing values. False means no record; true with value 0 is a real observed zero.',
    ),
});

/** Strongly typed per-day presence entry of a trend. */
export type ReportTrendPresenceDto = z.infer<typeof reportTrendPresenceSchema>;

/** Replaces `ReportMetricDto`. */
export const reportMetricSchema = z.object({
  kind: z.enum([
    'medication',
    'water',
    'sleep',
    'mood',
    'symptom',
    'meal',
    'activity',
  ]),
  value: z.string(),
  unit: z.string(),
  status: z.enum(['good', 'stable', 'needs_attention', 'insufficient_data']),
  delta: z.string(),
  direction: z.enum(['up', 'down', 'flat']),
  sparkline: z.array(z.number()),
  observedMetric: reportObservedMetricSchema.optional(),
});

/** Strongly typed metric item of the report dashboard. */
export type ReportMetricDto = z.infer<typeof reportMetricSchema>;

/** Replaces `ReportTrendDto`. */
export const reportTrendSchema = z.object({
  kind: z.enum([
    'medication',
    'water',
    'sleep',
    'mood',
    'symptom',
    'meal',
    'activity',
  ]),
  unit: z.string(),
  currentValue: z.string(),
  values: z
    .array(z.number())
    .describe(
      'Observed values only — unknown days are omitted, not zero-filled. ' +
        'BREAKING (since 2026-08-29): values.length no longer matches the date window length; ' +
        'use observedMetric.observedCount/expectedCount to align dates.',
    ),
  presence: z
    .array(reportTrendPresenceSchema)
    .describe(
      'One entry per calendar day in the requested window. Use it to locate days with no observation that are omitted from values.',
    ),
  observedMetric: reportObservedMetricSchema.optional(),
});

/** Strongly typed trend item of the report dashboard. */
export type ReportTrendDto = z.infer<typeof reportTrendSchema>;

/**
 * Replaces `ReportFindingDto`.
 *
 * `id` is the **stable identifier** of the finding, not a database key: findings
 * are computed from fixed rules (one per i18n key suffix), so the id is the
 * rule's name — `hydration_low`, `medication_stable`, `sleep_insufficient`.
 *
 * Clients need it to *reference* a finding without rewriting it: the generative
 * UI catalog accepts only `findingId`, and resolves the text from this payload,
 * so the model can choose which finding to show but never author its copy
 * (see `Lucent/plans/2026-10-31-generative-surface-endpoint.md` §一/§3.6).
 * Deriving the id from `kind` would be wrong — several rules share a kind.
 */
export const reportFindingSchema = z.object({
  id: z
    .string()
    .describe(
      'Stable rule identifier of this finding, e.g. "hydration_low". ' +
        'Stable across requests and languages; safe to reference.',
    )
    .meta({ example: 'hydration_low' }),
  kind: z.enum(['medication', 'hydration', 'sleep', 'general']),
  title: z.string(),
  body: z.string(),
  evidence: z
    .array(reportEvidenceRefSchema)
    .describe(
      'Auditable references behind this finding, expandable by the client.',
    ),
  feedback: reportInsightFeedbackSchema
    .nullable()
    .describe('Latest feedback the user left for this finding, or null.'),
});

/** Strongly typed finding of the report dashboard. */
export type ReportFindingDto = z.infer<typeof reportFindingSchema>;

/** Replaces `ReportPatternDto`. */
export const reportPatternSchema = z.object({
  id: z
    .string()
    .describe('Stable identifier of this pattern, e.g. "hydration_trend".')
    .meta({ example: 'hydration_trend' }),
  kind: z.enum(['medication', 'hydration', 'sleep', 'general']),
  title: z.string(),
  status: z.enum(['good', 'stable', 'needs_attention', 'insufficient_data']),
  body: z.string(),
  sparkline: z.array(z.number()),
  evidence: z
    .array(reportEvidenceRefSchema)
    .describe(
      'Auditable references behind this pattern, expandable by the client.',
    ),
  feedback: reportInsightFeedbackSchema
    .nullable()
    .describe('Latest feedback the user left for this pattern, or null.'),
});

/** Strongly typed pattern of the report dashboard. */
export type ReportPatternDto = z.infer<typeof reportPatternSchema>;

/**
 * The shared dashboard data shape. Replaces the former `@ApiProperty`
 * response class `ReportDashboardDataDto`.
 */
export const reportDashboardDataSchema = z.object({
  range: z.enum(REPORT_SUPPORTED_RANGES),
  startDate: z.string(),
  endDate: z.string(),
  generatedAt: z.string(),
  metrics: z.array(reportMetricSchema),
  trends: z.array(reportTrendSchema),
  findings: z.array(reportFindingSchema),
  patterns: z.array(reportPatternSchema),
  digestEnabled: z.boolean(),
});

/** Strongly typed report dashboard data payload. */
export type ReportDashboardDataDto = z.infer<typeof reportDashboardDataSchema>;

/**
 * Response schema of `GET /reports/dashboard` — wire-identical to
 * {@link reportDashboardDataSchema}. Replaces the former response class
 * `ReportDashboardResponseDto` (which extended `ReportDashboardDataDto`
 * without adding fields).
 */
export const reportDashboardResponseSchema = reportDashboardDataSchema;

/** Strongly typed report dashboard response body. */
export type ReportDashboardResponseDto = z.infer<
  typeof reportDashboardResponseSchema
>;
