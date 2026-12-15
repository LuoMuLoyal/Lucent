import { z } from 'zod';

export const adminRuntimeConfigSnapshotSchema = z
  .object({
    version: z.string(),
    source: z.enum(['env', 'remote', 'local-cache']),
    revision: z.string().nullable(),
    seq: z.number().int(),
    /** Non-prompt values only; prompts appear as sha256 fingerprints. */
    values: z.record(z.string(), z.unknown()),
    promptFingerprints: z.record(z.string(), z.string().nullable()),
    generatedAt: z.string(),
  })
  .strict();

export type AdminRuntimeConfigSnapshotDto = z.infer<
  typeof adminRuntimeConfigSnapshotSchema
>;

export const adminRetentionRunBodySchema = z
  .object({
    dryRun: z.boolean().default(true),
  })
  .strict();

export type AdminRetentionRunBodyDto = z.infer<typeof adminRetentionRunBodySchema>;

export const adminRetentionRunResponseSchema = z
  .object({
    dryRun: z.boolean(),
    categories: z.record(z.string(), z.number().int().nonnegative()),
    generatedAt: z.string(),
  })
  .strict()
  .meta({
    example: {
      dryRun: true,
      categories: {
        expiredSessions: 2,
        readNotifications: 18,
        expiredFeedback: 0,
        productEventLog: 140,
        softDeletedAccounts: 1,
      },
      generatedAt: '2026-01-15T08:30:00.000Z',
    },
  });

export type AdminRetentionRunResponseDto = z.infer<
  typeof adminRetentionRunResponseSchema
>;

export const adminKnowledgeImportsSummarySchema = z
  .object({
    total: z.number().int().nonnegative(),
    byStatus: z.record(z.string(), z.number().int().nonnegative()),
    recent: z.array(
      z.object({
        id: z.string(),
        sourceKey: z.string(),
        sourceName: z.string(),
        status: z.string(),
        importedRowCount: z.number().int().nullable(),
        rejectedRowCount: z.number().int().nullable(),
        createdAt: z.string(),
      }),
    ),
    generatedAt: z.string(),
  })
  .strict();

export type AdminKnowledgeImportsSummaryDto = z.infer<
  typeof adminKnowledgeImportsSummarySchema
>;

export const adminShareListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    userId: z.uuid().optional(),
    status: z.enum(['active', 'revoked', 'expired', 'all']).default('all'),
  })
  .strict();

export type AdminShareListQueryDto = z.infer<typeof adminShareListQuerySchema>;

export const adminShareSummarySchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    userEmail: z.email().nullable(),
    eventId: z.string().nullable(),
    expiresAt: z.string(),
    revokedAt: z.string().nullable(),
    accessCount: z.number().int().nonnegative(),
    createdAt: z.string(),
    status: z.enum(['active', 'revoked', 'expired']),
  })
  .strict();

export const adminShareListResponseSchema = z
  .object({
    items: z.array(adminShareSummarySchema),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive().max(100),
  })
  .strict();

export type AdminShareListResponseDto = z.infer<
  typeof adminShareListResponseSchema
>;

export const adminLightragReindexBodySchema = z
  .object({
    workspace: z.enum(['qa', 'leaflet']).default('qa'),
    reset: z.boolean().default(false),
    dryRun: z.boolean().default(false),
    /** Cap ingest volume; omit for all eligible chunks. */
    limit: z.number().int().min(1).max(50_000).optional(),
  })
  .strict();

export type AdminLightragReindexBodyDto = z.infer<
  typeof adminLightragReindexBodySchema
>;

export const adminLightragReindexResponseSchema = z
  .object({
    workspace: z.enum(['qa', 'leaflet']),
    dryRun: z.boolean(),
    reset: z.boolean(),
    deleted: z.number().int().nonnegative(),
    enqueued: z.number().int().nonnegative(),
    eligible: z.number().int().nonnegative(),
    generatedAt: z.string(),
  })
  .strict()
  .meta({
    example: {
      workspace: 'qa',
      dryRun: false,
      reset: true,
      deleted: 0,
      enqueued: 120,
      eligible: 120,
      generatedAt: '2026-01-15T08:30:00.000Z',
    },
  });

export type AdminLightragReindexResponseDto = z.infer<
  typeof adminLightragReindexResponseSchema
>;

export const adminExportRetryResponseSchema = z
  .object({
    id: z.string(),
    status: z.string(),
    queued: z.boolean(),
  })
  .strict()
  .meta({
    example: {
      id: '8f1c2f7e-9d1a-4a5b-bc2d-3c4e5f6a7b8c',
      status: 'pending',
      queued: true,
    },
  });

export type AdminExportRetryResponseDto = z.infer<
  typeof adminExportRetryResponseSchema
>;
