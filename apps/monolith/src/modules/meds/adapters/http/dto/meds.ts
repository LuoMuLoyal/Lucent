import { z } from 'zod';
import { dateOnlySchema } from '../../../../../common/validators/iso-datetime.schema.js';
import {
  MEDS_MAX_DOSE,
  MEDS_MAX_PHASE_DAYS,
  MEDS_MAX_PHASES,
  MEDS_MAX_STOCK,
  MEDS_MAX_TOTAL,
  MEDS_MAX_UNIT_LENGTH,
} from '../../../domain/meds/meds.js';
import type {
  StockView,
  TaperView,
} from '../../../application/read_models/meds.js';

export const saveStockSchema = z
  .object({
    stock: z.number().int().min(0).max(MEDS_MAX_STOCK),
    total: z.number().int().min(0).max(MEDS_MAX_TOTAL).nullish(),
    refillAt: dateOnlySchema().nullish(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.total != null && value.stock > value.total) {
      ctx.addIssue({
        code: 'custom',
        message: 'stock must be <= total',
        path: ['stock'],
      });
    }
  });
export type SaveStockDto = z.infer<typeof saveStockSchema>;

const MEDS_MIN_DOSE = 0.0001;

const phaseInputSchema = z
  .object({
    dose: z.number().min(MEDS_MIN_DOSE).max(MEDS_MAX_DOSE),
    unit: z.string().trim().min(1).max(MEDS_MAX_UNIT_LENGTH),
    days: z
      .number()
      .int()
      .min(1)
      .max(MEDS_MAX_PHASE_DAYS)
      .nullish()
      .describe('Duration in days; null/omitted means ongoing.'),
  })
  .strict();

export const saveTaperSchema = z
  .object({
    startDate: dateOnlySchema(),
    phases: z.array(phaseInputSchema).min(1).max(MEDS_MAX_PHASES),
  })
  .strict();
export type SaveTaperDto = z.infer<typeof saveTaperSchema>;

export const queryDoseHistorySchema = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM'),
  })
  .strict();
export type QueryDoseHistoryDto = z.infer<typeof queryDoseHistorySchema>;

export const stockItemSchema = z.object({
  medId: z.string(),
  name: z.string(),
  strength: z.string().nullable(),
  stock: z.number().int().nullable(),
  total: z.number().int().nullable(),
  refillAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
}) satisfies z.ZodType<StockView>;
export type StockItemDto = z.infer<typeof stockItemSchema>;

export const stockListResponseSchema = z.object({
  items: z.array(stockItemSchema),
});
export type StockListResponseDto = z.infer<typeof stockListResponseSchema>;

export const taperPhaseSchema = z.object({
  dose: z.number(),
  unit: z.string(),
  days: z.number().int().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
});

export const taperResponseSchema = z.object({
  medId: z.string(),
  startDate: z.string().nullable(),
  phases: z.array(taperPhaseSchema),
}) satisfies z.ZodType<TaperView>;
export type TaperResponseDto = z.infer<typeof taperResponseSchema>;

export const doseHistoryDaySchema = z.object({
  date: z.string(),
  taken: z.number().int(),
  skipped: z.number().int(),
  missed: z.number().int(),
  planned: z.number().int(),
});

export const doseHistoryResponseSchema = z.object({
  month: z.string(),
  days: z.array(doseHistoryDaySchema),
  totals: z.object({
    taken: z.number().int(),
    skipped: z.number().int(),
    missed: z.number().int(),
    planned: z.number().int(),
  }),
  adherence: z.number().nullable(),
});
export type DoseHistoryResponseDto = z.infer<typeof doseHistoryResponseSchema>;
