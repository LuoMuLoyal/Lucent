/**
 * Pure projections from daily-record shapes to report dimension values.
 *
 * These are source data-shape details (not product thresholds): the ACL uses
 * them to project `DailyRecordFact` into the per-dimension daily metrics, and
 * keeping the parsing here makes the projections unit-testable without Nest or
 * Prisma. No framework or cross-module imports (ADR-0024 domain purity).
 */

/** Mood scale supported by the client quick-entry options. */
const MOOD_SCORE_MIN = 1;
const MOOD_SCORE_MAX = 5;
const MOOD_SCORE_GREAT = 5;
const MOOD_SCORE_GOOD = 4;
const MOOD_SCORE_NEUTRAL = 3;
const MOOD_SCORE_BAD = 2;
const MOOD_SCORE_TERRIBLE = 1;

const MOOD_LABEL_SCORES: Readonly<Record<string, number>> = {
  great: MOOD_SCORE_GREAT,
  good: MOOD_SCORE_GOOD,
  okay: MOOD_SCORE_NEUTRAL,
  bad: MOOD_SCORE_BAD,
  terrible: MOOD_SCORE_TERRIBLE,
};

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

function parseScaleNumber(
  raw: unknown,
  min: number,
  max: number,
): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= min && raw <= max ? raw : null;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= min && parsed <= max
      ? parsed
      : null;
  }
  return null;
}

/**
 * Parses a mood record's score on the 1–5 scale.
 *
 * The quick-entry client writes structured `payload.moodLevel` / `moodLabel`;
 * older records may only carry a numeric `value` or a localized title, so
 * those are supported as fallbacks. `null` means the record carries no usable
 * mood score, and callers must treat that as unknown rather than zero.
 */
export function parseMoodScore(input: {
  value: string | null;
  title: string | null;
  payload: unknown;
}): number | null {
  const payload = asPlainRecord(input.payload);
  if (payload != null) {
    const level = parseScaleNumber(
      payload['moodLevel'],
      MOOD_SCORE_MIN,
      MOOD_SCORE_MAX,
    );
    if (level != null) {
      return level;
    }
    const label = payload['moodLabel'];
    if (typeof label === 'string') {
      const mapped = MOOD_LABEL_SCORES[label.trim().toLowerCase()];
      if (mapped != null) {
        return mapped;
      }
    }
  }

  const numericValue = parseScaleNumber(
    input.value,
    MOOD_SCORE_MIN,
    MOOD_SCORE_MAX,
  );
  if (numericValue != null) {
    return numericValue;
  }

  return parseMoodScoreFromText(`${input.value ?? ''} ${input.title ?? ''}`);
}

function parseMoodScoreFromText(rawText: string): number | null {
  const text = rawText.toLowerCase();
  if (text.trim() === '') {
    return null;
  }
  if (
    text.includes('great') ||
    text.includes('很好') ||
    text.includes('开心')
  ) {
    return MOOD_SCORE_GREAT;
  }
  if (
    text.includes('terrible') ||
    text.includes('awful') ||
    text.includes('很糟') ||
    text.includes('很差')
  ) {
    return MOOD_SCORE_TERRIBLE;
  }
  if (
    text.includes('bad') ||
    text.includes('不好') ||
    text.includes('难过') ||
    text.includes('低落') ||
    text.includes('sad')
  ) {
    return MOOD_SCORE_BAD;
  }
  if (
    text.includes('ok') ||
    text.includes('fine') ||
    text.includes('还好') ||
    text.includes('一般') ||
    text.includes('普通')
  ) {
    return MOOD_SCORE_NEUTRAL;
  }
  if (
    text.includes('good') ||
    text.includes('happy') ||
    text.includes('不错') ||
    text.includes('好')
  ) {
    return MOOD_SCORE_GOOD;
  }
  return null;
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
