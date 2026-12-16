import { z } from 'zod';
import {
  HEALTH_CHECK_STATUSES,
  HEALTH_INDICATOR_STATUSES,
} from '../../../../../app.dto.js';

const sidecarBackendSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    envKeys: z.array(z.string()),
    note: z.string().optional(),
  })
  .strict();

const capabilityDeclarationSchema = z
  .object({
    id: z.string(),
    kind: z.enum(['toggle', 'choice']),
    label: z.string(),
    envKey: z.string(),
    declared: z.union([z.boolean(), z.string()]),
    composeProfile: z.string().optional(),
    composeProfiles: z.array(z.string()).optional(),
    nestModule: z.string().optional(),
    backendOwnership: z.enum(['lucent', 'sidecar']).optional(),
    choices: z.array(z.string()).optional(),
    requires: z.array(z.string()).optional(),
    conflicts: z.array(z.string()).optional(),
    sidecarBackends: z.array(sidecarBackendSchema).optional(),
  })
  .strict();

/**
 * Operations status for this Lucent process: sidecar enablement, capability
 * declarations (env toggle/choice), plus a deep health snapshot. Flags and
 * indicator names only — no base URLs, keys or internal hostnames.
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
    capabilities: z
      .array(capabilityDeclarationSchema)
      .describe(
        'Self-host capability catalog resolved against env / runtime snapshot.',
      ),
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
      capabilities: [
        {
          id: 'lightrag',
          kind: 'toggle',
          label: 'LightRAG retrieval',
          envKey: 'LIGHTRAG_ENABLED',
          declared: true,
          composeProfile: 'lightrag',
          backendOwnership: 'sidecar',
        },
        {
          id: 'storage',
          kind: 'choice',
          label: 'Object storage',
          envKey: 'STORAGE_PROVIDER',
          declared: 's3',
          composeProfile: 'rustfs',
          backendOwnership: 'lucent',
          choices: ['s3', 'tencent-cos', 'ali-oss', 'local'],
        },
        {
          id: 'push',
          kind: 'choice',
          label: 'Push provider',
          envKey: 'PUSH_PROVIDER',
          declared: 'none',
          backendOwnership: 'lucent',
          choices: ['none', 'log', 'jpush'],
        },
      ],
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
