import { z } from 'zod';
import { dateOnlySchema } from '../../../../../common/validators/iso-datetime.schema.js';
import {
  CYCLE_FLOWS,
  CYCLE_MAX_LIMIT,
  CYCLE_MAX_SYMPTOMS,
  CYCLE_MAX_SYMPTOM_LENGTH,
  CYCLE_TYPES,
} from '../../../domain/cycle/cycle.js';
import type { CycleView } from '../../../application/read_models/cycle.js';

const flowSchema = z.enum(CYCLE_FLOWS);
const symptomsSchema = z
  .array(z.string().trim().min(1).max(CYCLE_MAX_SYMPTOM_LENGTH))
  .max(CYCLE_MAX_SYMPTOMS);

export const createCycleSchema = z
  .object({
    date: dateOnlySchema(),
    type: z.enum(CYCLE_TYPES),
    flow: flowSchema.nullish(),
    symptoms: symptomsSchema.optional(),
    predicted: z.boolean().optional(),
    uncertain: z.boolean().optional(),
  })
  .strict();
export type CreateCycleDto = z.infer<typeof createCycleSchema>;

export const updateCycleSchema = z
  .object({
    date: dateOnlySchema().optional(),
    type: z.enum(CYCLE_TYPES).optional(),
    flow: flowSchema.nullish(),
    symptoms: symptomsSchema.optional(),
    predicted: z.boolean().optional(),
    uncertain: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
export type UpdateCycleDto = z.infer<typeof updateCycleSchema>;

export const queryCycleSchema = z
  .object({
    from: dateOnlySchema(),
    to: dateOnlySchema(),
    limit: z.coerce.number().int().min(1).max(CYCLE_MAX_LIMIT).optional(),
  })
  .strict();
export type QueryCycleDto = z.infer<typeof queryCycleSchema>;

export const cycleResponseSchema = z.object({
  id: z.string(),
  date: z.string(),
  type: z.enum(CYCLE_TYPES),
  flow: z.string().nullable(),
  symptoms: z.array(z.string()),
  predicted: z.boolean(),
  uncertain: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
}) satisfies z.ZodType<CycleView>;
export type CycleResponseDto = z.infer<typeof cycleResponseSchema>;

export const cycleListResponseSchema = z.object({
  items: z.array(cycleResponseSchema),
  total: z.number().int(),
});
export type CycleListResponseDto = z.infer<typeof cycleListResponseSchema>;
