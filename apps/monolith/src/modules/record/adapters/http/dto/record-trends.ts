import { z } from 'zod';
import { RecordKind } from '../../../../../common/contracts/prisma.js';

/**
 * Standard Schema (zod 4) for `GET /record/trends` (200).
 *
 * Per-kind daily points cover every day of the trailing window (unrecorded
 * days carry `recorded=false` and `value=null`), together with coverage and
 * the current/previous-window means and delta.
 */
export const dailyRecordTrendsResponseSchema = z.object({
  period: z
    .enum(['week', 'month'])
    .describe('Trailing window length that was aggregated.'),
  windowStart: z
    .string()
    .describe('First day of the current window (YYYY-MM-DD).'),
  windowEnd: z
    .string()
    .describe('Anchor day / last day of the current window (YYYY-MM-DD).'),
  previousWindowStart: z
    .string()
    .describe('First day of the equal-length previous window (YYYY-MM-DD).'),
  previousWindowEnd: z
    .string()
    .describe('Last day of the equal-length previous window (YYYY-MM-DD).'),
  aggregates: z
    .array(
      z.object({
        kind: z
          .enum(RecordKind)
          .describe('Daily record kind in the canonical trend order.'),
        points: z
          .array(
            z.object({
              date: z.string().describe('Calendar day in YYYY-MM-DD format.'),
              recorded: z
                .boolean()
                .describe(
                  'Whether at least one record of this kind exists on the day.',
                ),
              value: z
                .number()
                .nullable()
                .describe(
                  'Aggregated numeric value for the day; null for unrecorded days and for recorded days without a comparable value.',
                ),
            }),
          )
          .describe('One point for every day of the current window, in order.'),
        recordedDays: z
          .number()
          .int()
          .describe('Number of days with at least one record of this kind.'),
        mean: z
          .number()
          .nullable()
          .describe('Mean over recorded days with a numeric value.'),
        previousMean: z
          .number()
          .nullable()
          .describe('Mean over the previous window, using the same rule.'),
        delta: z
          .number()
          .nullable()
          .describe(
            'mean minus previousMean when both windows have a valued day.',
          ),
      }),
    )
    .describe('Aggregates for the eight daily record kinds.'),
});

/** Strongly typed response body of `GET /record/trends`. */
export type DailyRecordTrendsResponseDto = z.infer<
  typeof dailyRecordTrendsResponseSchema
>;
