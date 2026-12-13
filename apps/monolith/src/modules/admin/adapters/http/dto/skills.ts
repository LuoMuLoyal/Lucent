import { z } from 'zod';

export const adminSkillListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    q: z.string().trim().min(1).max(120).optional(),
    userId: z.uuid().optional(),
    enabled: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) =>
        value === undefined ? undefined : value === 'true',
      ),
  })
  .strict();

export type AdminSkillListQueryDto = z.infer<typeof adminSkillListQuerySchema>;

export const adminSkillSummarySchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    userEmail: z.email().nullable(),
    slug: z.string(),
    name: z.string(),
    description: z.string(),
    /** Body length only — full prompt text is not listed in admin summaries. */
    bodyChars: z.number().int().nonnegative(),
    enabled: z.boolean(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .strict();

export type AdminSkillSummaryDto = z.infer<typeof adminSkillSummarySchema>;

export const adminSkillListResponseSchema = z
  .object({
    items: z.array(adminSkillSummarySchema),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive().max(100),
  })
  .strict();

export type AdminSkillListResponseDto = z.infer<
  typeof adminSkillListResponseSchema
>;

export const adminSkillPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.enabled !== undefined ||
      value.name !== undefined ||
      value.description !== undefined,
    { message: 'At least one field is required.' },
  );

export type AdminSkillPatchDto = z.infer<typeof adminSkillPatchSchema>;
