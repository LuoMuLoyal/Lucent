/** Habit limits and pure normalizers (lightweight check-ins). */

export const HABIT_DEFAULT_LIMIT = 50;
export const HABIT_MAX_LIMIT = 100;
export const HABIT_MAX_CHECKIN_LIMIT = 500;
export const HABIT_MAX_NAME = 80;
export const HABIT_MAX_TARGET = 50;
export const HABIT_MAX_RANGE_DAYS = 366;
export const HABIT_MAX_CHECKIN_COUNT = 999;
const MS_PER_DAY = 86_400_000;

export function normalizeHabitName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (name.length === 0 || name.length > HABIT_MAX_NAME) return null;
  return name;
}

export function isValidHabitTarget(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= HABIT_MAX_TARGET;
}

export function isValidHabitCount(value: number): boolean {
  return (
    Number.isInteger(value) && value >= 0 && value <= HABIT_MAX_CHECKIN_COUNT
  );
}

export function isValidHabitRange(from: Date, to: Date): boolean {
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return false;
  if (from > to) return false;
  return (
    Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY) <=
    HABIT_MAX_RANGE_DAYS
  );
}
