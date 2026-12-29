import { z } from 'zod';
import { dateOnlySchema } from '../../../../../common/validators/iso-datetime.schema.js';
import {
  HABIT_MAX_CHECKIN_COUNT,
  HABIT_MAX_CHECKIN_LIMIT,
  HABIT_MAX_LIMIT,
  HABIT_MAX_TARGET,
} from '../../../domain/habit/habit.js';
import type {
  HabitCheckinView,
  HabitView,
} from '../../../application/read_models/habit.js';

const HABIT_NAME_MAX_LENGTH = 80;

export const createHabitSchema = z
  .object({
    name: z.string().trim().min(1).max(HABIT_NAME_MAX_LENGTH),
    targetPerDay: z.number().int().min(1).max(HABIT_MAX_TARGET).optional(),
    active: z.boolean().optional(),
  })
  .strict();
export type CreateHabitDto = z.infer<typeof createHabitSchema>;

export const updateHabitSchema = z
  .object({
    name: z.string().trim().min(1).max(HABIT_NAME_MAX_LENGTH).optional(),
    targetPerDay: z.number().int().min(1).max(HABIT_MAX_TARGET).optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });
export type UpdateHabitDto = z.infer<typeof updateHabitSchema>;

export const queryHabitSchema = z
  .object({
    active: z.enum(['true', 'false']).optional(),
    limit: z.coerce.number().int().min(1).max(HABIT_MAX_LIMIT).optional(),
  })
  .strict();
export type QueryHabitDto = z.infer<typeof queryHabitSchema>;

export const queryHabitCheckinsSchema = z
  .object({
    from: dateOnlySchema(),
    to: dateOnlySchema(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(HABIT_MAX_CHECKIN_LIMIT)
      .optional(),
  })
  .strict();
export type QueryHabitCheckinsDto = z.infer<typeof queryHabitCheckinsSchema>;

export const saveHabitCheckinSchema = z
  .object({
    count: z.number().int().min(0).max(HABIT_MAX_CHECKIN_COUNT),
  })
  .strict();
export type SaveHabitCheckinDto = z.infer<typeof saveHabitCheckinSchema>;

export const habitResponseSchema = z.object({
  id: z.string().meta({ example: 'habit_123' }),
  name: z.string().meta({ example: 'Drink water' }),
  targetPerDay: z.number().int().meta({ example: 8 }),
  active: z.boolean().meta({ example: true }),
  createdAt: z.string().meta({ example: '2026-12-23T00:00:00.000Z' }),
  updatedAt: z.string().meta({ example: '2026-12-23T00:00:00.000Z' }),
}) satisfies z.ZodType<HabitView>;
export type HabitResponseDto = z.infer<typeof habitResponseSchema>;

export const habitListResponseSchema = z.object({
  items: z.array(habitResponseSchema),
  total: z.number().int(),
});
export type HabitListResponseDto = z.infer<typeof habitListResponseSchema>;

export const habitCheckinResponseSchema = z.object({
  habitId: z.string().meta({ example: 'habit_123' }),
  date: z.string().meta({ example: '2026-12-23' }),
  count: z.number().int().meta({ example: 3 }),
}) satisfies z.ZodType<HabitCheckinView>;
export type HabitCheckinResponseDto = z.infer<
  typeof habitCheckinResponseSchema
>;

export const habitCheckinListResponseSchema = z.object({
  items: z.array(habitCheckinResponseSchema),
  total: z.number().int(),
});
export type HabitCheckinListResponseDto = z.infer<
  typeof habitCheckinListResponseSchema
>;
