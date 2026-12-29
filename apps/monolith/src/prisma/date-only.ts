/**
 * Prisma 8 reads `@db.Date` / `Date` contract fields as ISO `YYYY-MM-DD`
 * strings. Domain code still uses UTC-midnight `Date` values, so persistence
 * converts at the boundary.
 */

/** Parse a contract date-only string into a UTC-midnight Date. */
const DATE_ONLY_LENGTH = 10;

export function dateOnlyFromDb(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Parse a nullable contract date-only string. */
export function dateOnlyFromDbOrNull(value: string | null): Date | null {
  return value == null ? null : dateOnlyFromDb(value);
}

/** Serialize a Date to the contract date-only string. */
export function dateOnlyToDb(value: Date): string {
  return value.toISOString().slice(0, DATE_ONLY_LENGTH);
}

/** Serialize a nullable Date to the contract date-only string. */
export function dateOnlyToDbOrNull(value: Date | null): string | null {
  return value == null ? null : dateOnlyToDb(value);
}
