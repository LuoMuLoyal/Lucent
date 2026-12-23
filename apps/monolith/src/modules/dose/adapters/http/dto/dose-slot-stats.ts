import { z } from 'zod';

import { dateOnlySchema } from '../../../../../common/validators/iso-datetime.schema.js';
import type { DoseSlotStatsResource } from '../../../application/ports/dose-log-resource.js';

/** Standard Schema (zod 4) for `GET /dose/stats` query parameters. */
export const doseSlotStatsQuerySchema = z
  .object({
    date: dateOnlySchema().describe(
      'Calendar date in YYYY-MM-DD format (user-local day).',
    ),
  })
  .strict();

export type DoseSlotStatsQueryDto = z.infer<typeof doseSlotStatsQuerySchema>;

/**
 * Response schema for `GET /dose/stats` — the flat ObservedMetric contract
 * plus the explicit slot counts that back the adherence denominator.
 */
export const medicationSlotStatsSchema = z.object({
  value: z
    .number()
    .nullable()
    .describe('Adherence percentage (0-100), or null when no slot is due.'),
  state: z.enum(['observed', 'unknown']),
  coverage: z.enum(['sufficient', 'partial', 'none']),
  sources: z.array(
    z.enum(['manual', 'health_platform', 'reminder_plan', 'derived']),
  ),
  observedCount: z.number().int().min(0),
  expectedCount: z.number().int().min(0).nullable(),
  takenCount: z.number().int().min(0),
  skippedCount: z.number().int().min(0),
  unconfirmedCount: z.number().int().min(0),
  overdueUnconfirmedCount: z.number().int().min(0),
  windowStart: z.string(),
  windowEnd: z.string(),
});

export const doseSlotStatsResponseSchema =
  medicationSlotStatsSchema satisfies z.ZodType<DoseSlotStatsResource>;

export type DoseSlotStatsResponseDto = DoseSlotStatsResource;
