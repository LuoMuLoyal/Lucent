import { z } from 'zod';

const CONNECTOR_STATUSES = [
  'ready',
  'unreachable',
  'auth_expired',
  'needs_auth',
] as const;

export const adminConnectorListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    q: z.string().trim().min(1).max(120).optional(),
    userId: z.uuid().optional(),
    status: z.enum(CONNECTOR_STATUSES).optional(),
    enabled: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) =>
        value === undefined ? undefined : value === 'true',
      ),
  })
  .strict();

export type AdminConnectorListQueryDto = z.infer<
  typeof adminConnectorListQuerySchema
>;

export const adminConnectorSummarySchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    userEmail: z.email().nullable(),
    slug: z.string(),
    displayName: z.string(),
    transport: z.string(),
    url: z.string(),
    authMode: z.string(),
    enabled: z.boolean(),
    status: z.enum(CONNECTOR_STATUSES),
    lastError: z.string().nullable(),
    lastProbedAt: z.iso.datetime().nullable(),
    hasCredential: z.boolean(),
    toolCount: z.number().int().nonnegative(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .strict();

export type AdminConnectorSummaryDto = z.infer<
  typeof adminConnectorSummarySchema
>;

export const adminConnectorListResponseSchema = z
  .object({
    items: z.array(adminConnectorSummarySchema),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive().max(100),
  })
  .strict();

export type AdminConnectorListResponseDto = z.infer<
  typeof adminConnectorListResponseSchema
>;

export const adminConnectorPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .refine(
    (value) => value.enabled !== undefined || value.displayName !== undefined,
    { message: 'At least one field is required.' },
  );

export type AdminConnectorPatchDto = z.infer<typeof adminConnectorPatchSchema>;

export const adminConnectorProbeResponseSchema = z
  .object({
    ok: z.boolean(),
    status: z.enum(CONNECTOR_STATUSES),
    toolCount: z.number().int().nonnegative(),
    error: z.string().nullable(),
    toolsPreserved: z.boolean(),
    connector: adminConnectorSummarySchema,
  })
  .strict();

export type AdminConnectorProbeResponseDto = z.infer<
  typeof adminConnectorProbeResponseSchema
>;
