/**
 * Report insight feedback vocabulary and target rules.
 *
 * Report findings/patterns are derived insights, not persisted suggestion
 * cards, so they cannot reuse `UserSuggestionFeedback` (whose rows are tied to
 * a suggestion card and drive scoring/suppression). The target ids are the
 * same stable rule identifiers exposed in the dashboard payload; feedback is
 * stored per user and target, independent of the rolling window.
 */

/** Which derived insight block a feedback entry refers to. */
export const REPORT_INSIGHT_TARGET_TYPES = ['finding', 'pattern'] as const;

export type ReportInsightTargetType =
  (typeof REPORT_INSIGHT_TARGET_TYPES)[number];

/** Feedback choices exposed by the report insight cards. */
export const REPORT_INSIGHT_FEEDBACK_VALUES = [
  'useful',
  'not_applicable',
] as const;

export type ReportInsightFeedbackValue =
  (typeof REPORT_INSIGHT_FEEDBACK_VALUES)[number];

/** Stable identifiers of dashboard findings (wire contract). */
export const REPORT_FINDING_IDS = {
  hydrationLow: 'hydration_low',
  medicationStable: 'medication_stable',
  sleepInsufficient: 'sleep_insufficient',
} as const;

/** Stable identifiers of dashboard patterns (wire contract). */
export const REPORT_PATTERN_IDS = {
  medicationAdherence: 'medication_adherence',
  hydrationTrend: 'hydration_trend',
  sleepTrend: 'sleep_trend',
} as const;

const FINDING_ID_SET: ReadonlySet<string> = new Set(
  Object.values(REPORT_FINDING_IDS),
);

const PATTERN_ID_SET: ReadonlySet<string> = new Set(
  Object.values(REPORT_PATTERN_IDS),
);

/** True when the target type/id pair names an actual dashboard insight. */
export function isKnownReportInsightTarget(
  targetType: ReportInsightTargetType,
  targetId: string,
): boolean {
  if (targetType === 'finding') {
    return FINDING_ID_SET.has(targetId);
  }
  return PATTERN_ID_SET.has(targetId);
}
