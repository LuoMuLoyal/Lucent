/**
 * Pure projections from daily-record shapes to report dimension values.
 *
 * These are source data-shape details (not product thresholds): the ACL uses
 * them to project `DailyRecordFact` into the per-dimension daily metrics, and
 * keeping the parsing here makes the projections unit-testable without Nest or
 * Prisma. No framework or cross-module imports (ADR-0024 domain purity).
 */

/** Mood scale bounds shared by dashboard scale metadata. */
const MOOD_SCORE_MIN = 1;
const MOOD_SCORE_MAX = 5;

/** Severity vocabulary shared with the record domain and context allergies. */
const SYMPTOM_SEVERITY_SCORES: Readonly<Record<string, number>> = {
  mild: 1,
  moderate: 2,
  severe: 3,
};

function asPlainRecord(raw: unknown): Record<string, unknown> | null {
  return raw != null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

/**
 * Parses a symptom record's structured severity (`payload.severity`).
 *
 * `unknown` (and missing/invalid values) map to `null`: the client explicitly
 * says it cannot judge, so it must not be treated as the mildest severity.
 */
export function parseSymptomSeverityScore(payload: unknown): number | null {
  const record = asPlainRecord(payload);
  const severity = record?.['severity'];
  if (typeof severity !== 'string') {
    return null;
  }
  return SYMPTOM_SEVERITY_SCORES[severity.trim()] ?? null;
}

export const REPORT_DIMENSION_SCALE = {
  moodMin: MOOD_SCORE_MIN,
  moodMax: MOOD_SCORE_MAX,
  symptomMin: 1,
  symptomMax: 3,
} as const;
