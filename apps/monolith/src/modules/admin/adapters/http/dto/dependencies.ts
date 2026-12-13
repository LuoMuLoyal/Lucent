import { z } from 'zod';
import {
  HEALTH_CHECK_STATUSES,
  HEALTH_INDICATOR_STATUSES,
} from '../../../../../app.dto.js';

/**
 * Operations status for this Lucent process: sidecar enablement plus a deep
 * health snapshot. Flags and indicator names only — no base URLs, keys or
 * internal hostnames.
 */
export const adminDependenciesResponseSchema = z
  .object({
    lightrag: z
      .object({
        enabled: z
          .boolean()
          .describe('Whether LIGHTRAG_ENABLED is on for this process.'),
      })
      .describe('LightRAG retrieval sidecar.'),
    semantica: z
      .object({
        enabled: z
          .boolean()
          .describe('Whether SEMANTICA_ENABLED is on for this process.'),
      })
      .describe('Semantica ontology sidecar.'),
    mem0: z
      .object({
        enabled: z
          .boolean()
          .describe('Whether MEM0_ENABLED is on for this process.'),
      })
      .describe('Mem0 memory sidecar.'),
    health: z
      .object({
        status: z.enum(HEALTH_CHECK_STATUSES),
        details: z.record(
          z.string(),
          z.object({
            status: z.enum(HEALTH_INDICATOR_STATUSES),
            message: z.string().optional(),
            durationMs: z.number().optional(),
          }),
        ),
      })
      .describe('Deep health indicators (database / cache / app).'),
    generatedAt: z
      .string()
      .describe('Response generation time (ISO 8601).'),
  })
  .meta({
    example: {
      lightrag: { enabled: true },
      semantica: { enabled: false },
      mem0: { enabled: false },
      health: {
        status: 'ok',
        details: {
          app: { status: 'up' },
          database: { status: 'up', durationMs: 4 },
          cache: { status: 'up', durationMs: 2 },
        },
      },
      generatedAt: '2026-01-16T08:30:00.000Z',
    },
  });

export type AdminDependenciesResponseDto = z.infer<
  typeof adminDependenciesResponseSchema
>;
