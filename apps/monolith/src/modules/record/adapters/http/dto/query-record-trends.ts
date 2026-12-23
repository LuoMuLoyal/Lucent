import { z } from 'zod';
import { dateOnlySchema } from '../../../../../common/validators/iso-datetime.schema.js';

/**
 * Standard Schema (zod 4) for `GET /record/trends` query parameters.
 *
 * `date` is the anchor day the window ends on; `period` selects week (7 days)
 * or month (30 days) and defaults to week. Unknown keys are rejected.
 */
export const queryDailyRecordTrendsSchema = z
  .object({
    date: dateOnlySchema()
      .describe(
        'Anchor date in YYYY-MM-DD format; the window ends on this date.',
      )
      .meta({ example: '2026-07-07' }),
    period: z
      .enum(['week', 'month'])
      .describe('Trailing window length: week (7 days) or month (30 days).')
      .meta({ example: 'week' })
      .optional(),
  })
  .strict();

/** Strongly typed query object of `GET /record/trends`. */
export type QueryDailyRecordTrendsDto = z.infer<
  typeof queryDailyRecordTrendsSchema
>;
