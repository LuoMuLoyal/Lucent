/**
 * Lab report/result domain rules.
 *
 * Values may be numeric (with optional low/high range) or qualitative text.
 * A stored flag is never invented: when no explicit flag is supplied it is
 * derived from value + range, and otherwise stays `unknown`.
 */

export const LAB_DEFAULT_LIMIT = 20;
export const LAB_MAX_LIMIT = 50;
export const LAB_MAX_RESULTS = 200;
export const LAB_MAX_TRENDS = 50;
export const LAB_MAX_TREND_POINTS = 1000;
export const LAB_MAX_TITLE = 120;
export const LAB_MAX_TYPE = 32;
export const LAB_MAX_LAB = 80;
export const LAB_MAX_NOTE = 500;
export const LAB_MAX_NAME = 80;
export const LAB_MAX_TEXT = 80;
export const LAB_MAX_UNIT = 24;
export const LAB_MAX_RANGE_TEXT = 80;
export const LAB_MAX_VALUE = 1_000_000_000;
export const LAB_MAX_POSITION = 1000;
const TREND_HUNDRED = 100;
const DATE_ONLY_LENGTH = 10;

export const LAB_FLAGS = ['low', 'normal', 'high', 'unknown'] as const;
export type LabFlag = (typeof LAB_FLAGS)[number];

export interface LabReportSummary {
  id: string;
  title: string;
  type: string | null;
  lab: string | null;
  occurredAt: Date;
  source: string | null;
  resultCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface LabResultData {
  id: string;
  userId: string;
  reportId: string;
  name: string;
  value: number | null;
  text: string | null;
  unit: string | null;
  low: number | null;
  high: number | null;
  rangeText: string | null;
  flag: LabFlag;
  position: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface LabReportData {
  id: string;
  userId: string;
  title: string;
  type: string | null;
  lab: string | null;
  occurredAt: Date;
  note: string | null;
  source: string | null;
  results: LabResultData[];
  createdAt: Date;
  updatedAt: Date;
}

/** Computes the flag for a result from the explicit value/range when absent. */
export function resolveLabFlag(input: {
  flag?: LabFlag | null | undefined;
  value?: number | null | undefined;
  low?: number | null | undefined;
  high?: number | null | undefined;
}): LabFlag {
  if (input.flag != null) return input.flag;
  if (input.value == null) return 'unknown';
  if (input.low == null && input.high == null) return 'unknown';
  if (input.low != null && input.value < input.low) return 'low';
  if (input.high != null && input.value > input.high) return 'high';
  return 'normal';
}

export interface LabResultFact {
  reportId: string;
  occurredAt: Date;
  name: string;
  value: number | null;
  unit: string | null;
  low: number | null;
  high: number | null;
  rangeText: string | null;
  flag: LabFlag;
}

export interface LabTrendPoint {
  reportId: string;
  occurredAt: string;
  value: number;
  flag: LabFlag;
  low: number | null;
  high: number | null;
  rangeText: string | null;
  delta: number | null;
  deltaPct: number | null;
}

export interface LabTrendSeries {
  name: string;
  unit: string | null;
  points: LabTrendPoint[];
}

function round2(value: number): number {
  return Math.round(value * TREND_HUNDRED) / TREND_HUNDRED;
}

function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, DATE_ONLY_LENGTH);
}

/**
 * Groups numeric results by case-insensitive biomarker name and computes
 * per-point delta/percentage change vs the previous report. Text-only results
 * are skipped (no fabricated numeric trend).
 */
export function buildLabTrends(
  facts: readonly LabResultFact[],
  limit: number,
): { series: LabTrendSeries[]; total: number } {
  const grouped = new Map<
    string,
    { name: string; unit: string | null; points: LabResultFact[] }
  >();
  for (const fact of facts) {
    if (fact.value == null || !Number.isFinite(fact.value)) continue;
    const key = fact.name.trim().toLowerCase();
    if (key.length === 0) continue;
    let group = grouped.get(key);
    if (group == null) {
      group = { name: fact.name.trim(), unit: fact.unit, points: [] };
      grouped.set(key, group);
    } else if (group.unit == null && fact.unit != null) {
      group.unit = fact.unit;
    }
    group.points.push(fact);
  }

  const all: LabTrendSeries[] = [];
  for (const group of grouped.values()) {
    const sorted = [...group.points].sort(
      (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
    );
    const points: LabTrendPoint[] = [];
    let previous: number | null = null;
    for (const fact of sorted) {
      const value = fact.value as number;
      const delta = previous == null ? null : round2(value - previous);
      const deltaPct =
        previous == null || previous === 0
          ? null
          : round2(((value - previous) / Math.abs(previous)) * TREND_HUNDRED);
      points.push({
        reportId: fact.reportId,
        occurredAt: formatDateOnly(fact.occurredAt),
        value,
        flag: fact.flag,
        low: fact.low,
        high: fact.high,
        rangeText: fact.rangeText,
        delta,
        deltaPct,
      });
      previous = value;
    }
    all.push({ name: group.name, unit: group.unit, points });
  }
  all.sort((a, b) => {
    const byCount = b.points.length - a.points.length;
    if (byCount !== 0) return byCount;
    return a.name.localeCompare(b.name);
  });
  return { series: all.slice(0, limit), total: all.length };
}
