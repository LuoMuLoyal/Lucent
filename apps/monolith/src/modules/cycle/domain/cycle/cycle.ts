/** Cycle event limits and pure normalizers (user-private data). */

export const CYCLE_DEFAULT_LIMIT = 100;
export const CYCLE_MAX_LIMIT = 200;
export const CYCLE_MAX_RANGE_DAYS = 366;
const MS_PER_DAY = 86_400_000;
export const CYCLE_MAX_SYMPTOMS = 20;
export const CYCLE_MAX_SYMPTOM_LENGTH = 40;
export const CYCLE_TYPES = [
  'period',
  'symptoms',
  'intimacy',
  'fertile',
] as const;
export const CYCLE_FLOWS = ['none', 'light', 'medium', 'heavy'] as const;

export type CycleType = (typeof CYCLE_TYPES)[number];
export type CycleFlow = (typeof CYCLE_FLOWS)[number];

export function isCycleType(value: unknown): value is CycleType {
  return typeof value === 'string' && CYCLE_TYPES.includes(value as CycleType);
}

export function isCycleFlow(value: unknown): value is CycleFlow {
  return typeof value === 'string' && CYCLE_FLOWS.includes(value as CycleFlow);
}

/** Normalizes stored/input symptoms to trimmed unique non-empty strings. */
export function normalizeSymptoms(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const label = item.trim();
    if (label.length === 0 || label.length > CYCLE_MAX_SYMPTOM_LENGTH) continue;
    if (seen.has(label)) continue;
    seen.add(label);
    result.push(label);
    if (result.length >= CYCLE_MAX_SYMPTOMS) break;
  }
  return result;
}

/** Inclusive day span check for list queries. */
export function isValidCycleRange(from: Date, to: Date): boolean {
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return false;
  if (from > to) return false;
  const days = Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY);
  return days <= CYCLE_MAX_RANGE_DAYS;
}
