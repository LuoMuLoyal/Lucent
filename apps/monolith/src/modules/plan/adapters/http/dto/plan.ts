import { z } from 'zod';
import {
  PLAN_MAX_CALORIES,
  PLAN_MAX_DAYS,
  PLAN_MAX_DIFFICULTY,
  PLAN_MAX_LIMIT,
  PLAN_MAX_MACRO_G,
  PLAN_MAX_MEALS_PER_DAY,
  PLAN_MAX_SHORT_TEXT,
  PLAN_MAX_SUBTITLE,
  PLAN_MAX_TAG_LENGTH,
  PLAN_MAX_TAGS,
  PLAN_MAX_TITLE,
} from '../../../domain/plan/plan.js';
import type { PlanView } from '../../../application/read_models/plan.js';

const tagsSchema = z
  .array(
    z.string().trim().min(1).max(PLAN_MAX_TAG_LENGTH).describe('Plan tag.'),
  )
  .max(PLAN_MAX_TAGS);

const nullableShort = z.string().trim().min(1).max(PLAN_MAX_SHORT_TEXT);

const createFields = {
  title: z.string().trim().min(1).max(PLAN_MAX_TITLE).describe('Plan title.'),
  goal: nullableShort.nullable().describe('Plan goal label.').optional(),
  subtitle: z
    .string()
    .trim()
    .min(1)
    .max(PLAN_MAX_SUBTITLE)
    .nullable()
    .describe('Optional subtitle.')
    .optional(),
  calories: z
    .number()
    .int()
    .min(1)
    .max(PLAN_MAX_CALORIES)
    .describe('Daily calorie target.'),
  days: z
    .number()
    .int()
    .min(1)
    .max(PLAN_MAX_DAYS)
    .describe('Plan duration in days.'),
  mealsPerDay: z
    .number()
    .int()
    .min(1)
    .max(PLAN_MAX_MEALS_PER_DAY)
    .describe('Meals per day.'),
  proteinG: z.number().int().min(0).max(PLAN_MAX_MACRO_G).nullable().optional(),
  carbsG: z.number().int().min(0).max(PLAN_MAX_MACRO_G).nullable().optional(),
  fatG: z.number().int().min(0).max(PLAN_MAX_MACRO_G).nullable().optional(),
  tags: tagsSchema.nullable().optional(),
  difficulty: z
    .string()
    .trim()
    .min(1)
    .max(PLAN_MAX_DIFFICULTY)
    .nullable()
    .optional(),
  active: z.boolean().optional(),
  day: z.number().int().min(1).max(PLAN_MAX_DAYS).optional(),
};

/** Standard Schema for `POST /plans`. */
export const createPlanSchema = z.object(createFields).strict();
export type CreatePlanDto = z.infer<typeof createPlanSchema>;

/** Standard Schema for `PATCH /plans/:id`. */
export const updatePlanSchema = z
  .object({
    title: createFields.title.optional(),
    goal: createFields.goal,
    subtitle: createFields.subtitle,
    calories: createFields.calories.optional(),
    days: createFields.days.optional(),
    mealsPerDay: createFields.mealsPerDay.optional(),
    proteinG: createFields.proteinG,
    carbsG: createFields.carbsG,
    fatG: createFields.fatG,
    tags: createFields.tags,
    difficulty: createFields.difficulty,
    active: createFields.active,
    day: createFields.day,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
export type UpdatePlanDto = z.infer<typeof updatePlanSchema>;

/** Standard Schema for `GET /plans`. */
export const queryPlansSchema = z
  .object({
    active: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .describe('Filter by active state.')
      .optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PLAN_MAX_LIMIT)
      .describe(`Maximum plans to return (1-${String(PLAN_MAX_LIMIT)}).`)
      .optional(),
  })
  .strict();
export type QueryPlansDto = z.infer<typeof queryPlansSchema>;

/** Standard Schema for one plan response. */
export const planResponseSchema = z.object({
  id: z.string(),
  title: z.string(),
  goal: z.string().nullable(),
  subtitle: z.string().nullable(),
  calories: z.number().int(),
  days: z.number().int(),
  mealsPerDay: z.number().int(),
  proteinG: z.number().int().nullable(),
  carbsG: z.number().int().nullable(),
  fatG: z.number().int().nullable(),
  tags: z.array(z.string()),
  difficulty: z.string().nullable(),
  active: z.boolean(),
  day: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
}) satisfies z.ZodType<PlanView>;
export type PlanResponseDto = z.infer<typeof planResponseSchema>;

/** Standard Schema for `GET /plans` list responses. */
export const planListResponseSchema = z.object({
  items: z.array(planResponseSchema),
  total: z.number().int(),
});
export type PlanListResponseDto = z.infer<typeof planListResponseSchema>;
