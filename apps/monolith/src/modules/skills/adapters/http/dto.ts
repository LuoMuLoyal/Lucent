import { z } from 'zod';

const NAME_MAX = 80;
const TOOL_NAME_MAX = 80;
const ALLOW_LIST_MAX = 50;
const PAGE_SIZE_MAX = 100;
const SKILL_DESCRIPTION_MAX = 500;
const SKILL_BODY_MAX = 32_000;

const slugSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/)
  .describe('Tool-name prefix, unique per user.');

const allowListSchema = z
  .array(z.string().min(1).max(TOOL_NAME_MAX))
  .max(ALLOW_LIST_MAX)
  .nullable();

export const listQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGE_SIZE_MAX)
      .optional()
      .describe('Page size. Defaults to 50 and cannot exceed 100.'),
  })
  .strict();

export type ListQueryDto = z.infer<typeof listQuerySchema>;

export const skillWriteSchema = z
  .object({
    slug: slugSchema,
    name: z.string().min(1).max(NAME_MAX),
    description: z.string().min(1).max(SKILL_DESCRIPTION_MAX),
    body: z.string().min(1).max(SKILL_BODY_MAX),
    allowedTools: allowListSchema.optional(),
  })
  .strict();

export type SkillWriteDto = z.infer<typeof skillWriteSchema>;

export const skillPatchSchema = z
  .object({
    name: z.string().min(1).max(NAME_MAX).optional(),
    description: z.string().min(1).max(SKILL_DESCRIPTION_MAX).optional(),
    body: z.string().min(1).max(SKILL_BODY_MAX).optional(),
    allowedTools: allowListSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export type SkillPatchDto = z.infer<typeof skillPatchSchema>;

export const skillViewSchema = z.object({
  id: z.string().meta({ example: '0f4d3c1a-8b7e-4a2f-9c6d-5e3b1a2c4d6e' }),
  slug: z.string().meta({ example: 'triage' }),
  name: z.string().meta({ example: '分诊' }),
  description: z.string().meta({ example: '先问清主诉' }),
  body: z.string().meta({ example: '先问清主诉，再建议下一步。' }),
  allowedTools: z
    .array(z.string())
    .nullable()
    .meta({ example: ['get_user_profile'] }),
  enabled: z.boolean().meta({ example: true }),
  createdAt: z.string().meta({ example: '2026-12-03T04:00:00.000Z' }),
  updatedAt: z.string().meta({ example: '2026-12-03T04:00:00.000Z' }),
});

export const skillListSchema = z.object({
  items: z.array(skillViewSchema),
});

export const deletedSchema = z.object({
  deleted: z.literal(true).meta({ example: true }),
});
