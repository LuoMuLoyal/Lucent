import { z } from 'zod';
import {
  CONTEXT_SOURCES,
  TOOL_DISABLED_REASONS,
  TOOL_NAMES,
} from '../../../domain/policies/tool-permission.js';

/**
 * Standard Schema (zod 4) for one tool capability entry of
 * `GET /assistant/capabilities`. Replaces the former
 * `AssistantToolCapabilityDto` response class.
 */
export const assistantToolCapabilitySchema = z.object({
  name: z
    .enum(TOOL_NAMES)
    .describe('Stable tool identifier exposed to the client.'),
  requiredContextSources: z
    .array(z.enum(CONTEXT_SOURCES))
    .describe(
      `Context sources this tool requires before it may run. Allowed values: ${CONTEXT_SOURCES.join(', ')}.`,
    ),
  permittedByUser: z
    .boolean()
    .describe(
      'Whether the current user settings permit this tool in principle.',
    ),
  enabled: z
    .boolean()
    .describe('Whether this tool is currently executable for this user.'),
  implemented: z
    .boolean()
    .describe(
      'Whether the server has already implemented this tool beyond planning/foundation wiring.',
    ),
  disabledReason: z
    .enum(TOOL_DISABLED_REASONS)
    .nullable()
    .describe('Why the tool is currently disabled, or null when enabled.'),
  disabledMessage: z
    .string()
    .nullable()
    .describe(
      'English fallback prose when disabled; clients should localize disabledReason first.',
    ),
});

/** Strongly typed single-tool capability entry. */
export type AssistantToolCapabilityDto = z.infer<
  typeof assistantToolCapabilitySchema
>;

/**
 * Standard Schema (zod 4) for the authenticated user assistant capabilities
 * and permissions returned by `GET /assistant/capabilities`. Replaces the
 * former `AssistantCapabilitiesDataDto` response class.
 */
export const assistantCapabilitiesDataSchema = z.object({
  phase: z
    .literal('foundation')
    .describe('Current backend rollout phase for the assistant.'),
  assistantEnabled: z
    .boolean()
    .describe('Whether the user has left the assistant enabled in settings.'),
  assistantMemoryEnabled: z
    .boolean()
    .describe(
      'Whether cross-conversation assistant memory reuse is enabled for this user.',
    ),
  assistantContext: z
    .object({
      healthProfile: z
        .boolean()
        .describe(
          'Whether the assistant may read stored health profile, allergies, and conditions.',
        ),
      records: z
        .boolean()
        .describe('Whether the assistant may read recent daily records.'),
      sleepRecords: z
        .boolean()
        .describe(
          'Whether the assistant may read sleep records and summaries.',
        ),
      currentMedicines: z
        .boolean()
        .describe(
          'Whether the assistant may read current medicines and medicine-box data.',
        ),
    })
    .describe('Fine-grained assistant context permissions from user settings.'),
  chatModelConfigured: z
    .boolean()
    .describe(
      'Whether the current user has an effective constructible chat model (user-configured or deployment default).',
    ),
  interactiveChatReady: z
    .boolean()
    .describe(
      'Whether an actual end-user chat interaction route is ready to be exposed.',
    ),
  model: z
    .object({
      source: z.enum(['operator', 'user']),
      providerName: z.string().nullable(),
      modelId: z.string().nullable(),
      modelName: z.string().nullable(),
      reasoningEffort: z.string().nullable(),
      availableEfforts: z.array(z.string()),
      defaultEffort: z.string().nullable(),
      capabilities: z.object({
        input: z.array(z.enum(['text', 'image'])),
        toolUse: z.boolean(),
        structuredOutput: z.enum(['native', 'tools', 'none']),
      }),
      configVersion: z.string().nullable(),
      usable: z.boolean(),
      unavailableReason: z.string().nullable(),
    })
    .nullable()
    .describe(
      'Effective model description for this user; null when no model is configured.',
    ),
  inputModalities: z
    .array(z.enum(['text', 'image']))
    .describe('Input modalities accepted by the effective usable model.'),
  langGraphReady: z
    .boolean()
    .describe('Whether the LangGraph orchestration foundation is active.'),
  streamingSupported: z
    .boolean()
    .describe('Whether the current backend intends to stream responses.'),
  streamingTransport: z
    .literal('sse')
    .describe('Recommended streaming transport for the current chat contract.'),
  markdownRenderingRecommended: z
    .boolean()
    .describe(
      'Whether the frontend should expect Markdown output and render it faithfully.',
    ),
  ragEnabled: z
    .boolean()
    .describe(
      'Whether medicine-leaflet retrieval augmentation is currently enabled.',
    ),
  memoryAvailable: z
    .boolean()
    .describe(
      'Whether the Mem0 memory sidecar is enabled and credentialed on this deployment.',
    ),
  memoryUnavailableReason: z
    .string()
    .nullable()
    .describe(
      'Stable code when user memory is on but the sidecar is off (e.g. memory_disabled); clients localize by code.',
    ),
  deploymentNotices: z
    .array(
      z.object({
        code: z.string().describe('Stable notice code for client l10n.'),
        message: z
          .string()
          .describe(
            'English fallback prose; not a substitute for client l10n.',
          ),
      }),
    )
    .describe(
      'Deployment-level capability notices (sidecars off, model missing, etc.).',
    ),
  tools: z
    .array(assistantToolCapabilitySchema)
    .describe(
      'Tool-by-tool capability breakdown after combining system state and user permissions.',
    ),
  externalServers: z
    .array(
      z.object({
        slug: z.string(),
        displayName: z.string(),
        status: z.enum(['ready', 'unreachable', 'auth_expired', 'needs_auth']),
        tools: z.array(
          z.object({
            name: z.string(),
            enabled: z.boolean(),
          }),
        ),
      }),
    )
    .describe(
      'Connectors attached for this user, including the builtin map server when configured.',
    ),
  skills: z
    .array(
      z.object({
        slug: z.string(),
        name: z.string(),
        description: z.string(),
        enabled: z.boolean(),
      }),
    )
    .describe('Skills installed for this user.'),
  updatedAt: z
    .string()
    .nullable()
    .describe('ISO-8601 timestamp of the latest related settings update.'),
});

/** Strongly typed assistant capabilities and permissions payload. */
export type AssistantCapabilitiesDataDto = z.infer<
  typeof assistantCapabilitiesDataSchema
>;

/**
 * Backwards-compatible response alias for `GET /assistant/capabilities`;
 * identical to {@link AssistantCapabilitiesDataDto} on the wire.
 */
export type AssistantCapabilitiesResponseDto = AssistantCapabilitiesDataDto;
