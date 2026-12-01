/**
 * Data-retention policy — the single structured source for what gets deleted,
 * after how long, judged by what, and how.
 *
 * `RetentionService` reads the periods from here instead of keeping its own
 * constants, so the numbers in `docs/reference/retention.md` are a rendering of
 * this table rather than a second copy of it (`scripts/docs/code-tables.ts`).
 * Changing a period is therefore a one-line edit that updates both behaviour and
 * the published reference.
 *
 * `predicate` and `action` are prose for operators: they describe the SQL-shaped
 * condition and the statement used, not executable logic.
 */
export interface RetentionPolicyEntry {
  /** Table name as it appears in the database. */
  readonly table: string;
  /** Stable identifier used by the doc generator. */
  readonly id: string;
  /**
   * Retention window in days, or `null` when the row is removed as soon as it
   * expires (`expiresAt < now`) rather than after a fixed age.
   */
  readonly days: number | null;
  /** Condition the cleanup uses to select rows. */
  readonly predicate: string;
  /** Statement the cleanup issues. */
  readonly action: string;
}

/** Daily cleanup schedule (UTC). */
export const DATA_RETENTION_CRON = '0 3 * * *';

/**
 * Fixed retention windows, in days. `RetentionService` reads the number it
 * needs from here; the policy table below reuses the same values so the
 * published reference and the cleanup cannot disagree.
 */
export const FIXED_RETENTION_DAYS = {
  readNotification: 30,
  softDeletedAccount: 30,
  rawProductEvent: 90,
} as const;

export const RETENTION_POLICY: readonly RetentionPolicyEntry[] = [
  {
    id: 'userSession',
    table: 'UserSession',
    days: null,
    predicate: '`expiresAt < now`',
    action: '`deleteMany`',
  },
  {
    id: 'readNotification',
    table: 'UserNotification',
    days: FIXED_RETENTION_DAYS.readNotification,
    predicate: '`isRead && readAt < now-30d`',
    action: '`deleteMany`',
  },
  {
    id: 'suggestionFeedback',
    table: 'UserSuggestionFeedback',
    days: null,
    predicate: '`expiresAt < now`',
    action: '`deleteMany`',
  },
  {
    id: 'rawProductEvent',
    table: 'UserProductEventLog',
    days: FIXED_RETENTION_DAYS.rawProductEvent,
    predicate: '`occurredAt < now-90d`',
    action: '`deleteMany`',
  },
  {
    id: 'softDeletedAccount',
    table: 'User',
    days: FIXED_RETENTION_DAYS.softDeletedAccount,
    predicate: '`deletedAt < now-30d && status=deleted`',
    action: '`deleteMany`（FK 级联）',
  },
] as const;
