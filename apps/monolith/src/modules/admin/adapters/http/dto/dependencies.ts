import { z } from 'zod';
import {
  HEALTH_CHECK_STATUSES,
  HEALTH_INDICATOR_STATUSES,
} from '../../../../../app.dto.js';
import { CAPABILITY_RUNTIME_STATUSES } from '../../../../../config/capabilities/status-messages.js';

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
    status: z.enum(CAPABILITY_RUNTIME_STATUSES),
    operatorMessage: z
      .string()
      .describe('Operator-facing explanation of the current posture.'),
    userMessage: z
      .string()
      .nullable()
      .describe('End-user hint when the off/degraded state is user-visible.'),
    enableHint: z
      .string()
      .nullable()
      .describe('How to enable or leave degraded mode; null when healthy.'),
    note: z.string().optional(),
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

const sidecarDependencySchema = z
  .object({
    enabled: z.boolean().describe('Whether the sidecar env toggle is on.'),
    status: z.enum(CAPABILITY_RUNTIME_STATUSES),
    operatorMessage: z.string(),
    userMessage: z.string().nullable(),
    enableHint: z.string().nullable(),
  })
  .describe('Sidecar enablement plus human-readable posture.');

const postgresExtensionRowSchema = z
  .object({
    name: z.enum(['vector', 'pg_trgm', 'zhparser']),
    present: z.boolean(),
    role: z.string(),
  })
  .strict();

const postgresExtensionsSchema = z
  .object({
    status: z.enum(CAPABILITY_RUNTIME_STATUSES),
    operatorMessage: z.string(),
    userMessage: z.string().nullable(),
    enableHint: z.string().nullable(),
    extensions: z.array(postgresExtensionRowSchema),
  })
  .describe(
    'Installed Postgres extensions (vector / pg_trgm / zhparser) and soft-degrade hints for plain PG.',
  );

/**
 * Operations status for this Lucent process: sidecar enablement, capability
 * declarations (env toggle/choice + status messages), plus a deep health
 * snapshot. Flags and indicator names only — no base URLs, keys or hostnames.
 */
export const adminDependenciesResponseSchema = z
  .object({
    lightrag: sidecarDependencySchema.describe('LightRAG retrieval sidecar.'),
    semantica: sidecarDependencySchema.describe('Semantica ontology sidecar.'),
    mem0: sidecarDependencySchema.describe('Mem0 memory sidecar.'),
    postgresExtensions: postgresExtensionsSchema,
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
      lightrag: {
        enabled: true,
        status: 'active',
        operatorMessage: 'LightRAG retrieval is enabled (LIGHTRAG_ENABLED=true).',
        userMessage: null,
        enableHint: null,
      },
      semantica: {
        enabled: false,
        status: 'inactive',
        operatorMessage:
          'Semantica ontology is off (SEMANTICA_ENABLED=false). Related tools and ops soft-degrade; Nest modules may still load.',
        userMessage: 'Semantica ontology is not enabled on this deployment.',
        enableHint:
          'Set SEMANTICA_ENABLED=true and provide required secrets / sidecar URL, then restart (or publish runtime overlay where allowed).',
      },
      mem0: {
        enabled: false,
        status: 'inactive',
        operatorMessage:
          'Mem0 memory is off (MEM0_ENABLED=false). Related tools and ops soft-degrade; Nest modules may still load.',
        userMessage: 'Mem0 memory is not enabled on this deployment.',
        enableHint:
          'Set MEM0_ENABLED=true and provide required secrets / sidecar URL, then restart (or publish runtime overlay where allowed).',
      },
      postgresExtensions: {
        status: 'degraded',
        operatorMessage:
          'zhparser missing: optional Chinese FTS config only; ILIKE medicine search still works on plain Postgres.',
        userMessage: null,
        enableHint:
          'Optional: use lucent-db image or CREATE EXTENSION zhparser for Chinese FTS configs.',
        extensions: [
          {
            name: 'vector',
            present: true,
            role: 'pgvector embeddings when VECTOR_PROVIDER=pgvector',
          },
          {
            name: 'pg_trgm',
            present: true,
            role: 'Trigram GIN indexes',
          },
          {
            name: 'zhparser',
            present: false,
            role: 'Optional Chinese full-text parser',
          },
        ],
      },
      capabilities: [
        {
          id: 'lightrag',
          kind: 'toggle',
          label: 'LightRAG retrieval',
          envKey: 'LIGHTRAG_ENABLED',
          declared: true,
          status: 'active',
          operatorMessage:
            'LightRAG retrieval is enabled (LIGHTRAG_ENABLED=true).',
          userMessage: null,
          enableHint: null,
          composeProfile: 'lightrag',
          backendOwnership: 'sidecar',
        },
        {
          id: 'mail',
          kind: 'choice',
          label: 'Mail driver',
          envKey: 'MAIL_DRIVER',
          declared: 'log',
          status: 'degraded',
          operatorMessage:
            'Mail driver is log-only: messages are written to process logs and never leave the host.',
          userMessage:
            'This deployment does not send real email (mail is log-only).',
          enableHint: 'Set MAIL_DRIVER=smtp and configure SMTP_* secrets.',
          backendOwnership: 'lucent',
          choices: ['log', 'smtp'],
        },
        {
          id: 'push',
          kind: 'choice',
          label: 'Push provider',
          envKey: 'PUSH_PROVIDER',
          declared: 'none',
          status: 'inactive',
          operatorMessage: 'Push provider is inactive (PUSH_PROVIDER=none).',
          userMessage: 'Push notifications are disabled on this deployment.',
          enableHint: 'Set PUSH_PROVIDER=jpush or log.',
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
