/**
 * Meal plan summary limits and pure normalizers.
 *
 * A plan is a lightweight user-authored summary (title, goal, calories,
 * macros, duration) shown by the `meal.plan_summary` imported widget. It is
 * intentionally not a meal diary and does not replace daily records.
 */

export const PLAN_DEFAULT_LIMIT = 20;
export const PLAN_MAX_LIMIT = 50;
export const PLAN_MAX_TITLE = 80;
export const PLAN_MAX_SHORT_TEXT = 40;
export const PLAN_MAX_SUBTITLE = 120;
export const PLAN_MAX_CALORIES = 20_000;
export const PLAN_MAX_DAYS = 365;
export const PLAN_MAX_MEALS_PER_DAY = 12;
export const PLAN_MAX_MACRO_G = 2_000;
export const PLAN_MAX_TAGS = 10;
export const PLAN_MAX_TAG_LENGTH = 24;
export const PLAN_MAX_DIFFICULTY = 24;

/** Normalizes JSONB tags read from storage; malformed/old rows degrade to []. */
export function parsePlanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string') continue;
    const tag = value.trim();
    if (tag.length === 0 || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= PLAN_MAX_TAGS) break;
  }
  return tags;
}

/** Current calendar day must stay within the plan's duration. */
export function isValidPlanDay(day: number, days: number): boolean {
  return (
    Number.isInteger(day) && Number.isInteger(days) && day >= 1 && day <= days
  );
}
