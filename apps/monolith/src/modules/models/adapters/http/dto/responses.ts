import { z } from 'zod';
import {
  AUTH_METHODS,
  CONNECTION_STATUSES,
  INPUT_MODALITIES,
  MODEL_PROTOCOLS,
  STRUCTURED_OUTPUT_MODES,
  THINKING_EFFORTS,
} from '../../../domain/shared/model-values.js';

const isoDate = z.string().describe('ISO 8601 timestamp.');

const capabilitiesSchema = z.object({
  input: z.array(z.enum(INPUT_MODALITIES)),
  toolUse: z.boolean(),
  structuredOutput: z.enum(STRUCTURED_OUTPUT_MODES),
});

const thinkingSchema = z.object({
  supported: z.boolean(),
  defaultEffort: z.enum(THINKING_EFFORTS).nullable(),
  levels: z.array(
    z.object({
      effort: z.enum(THINKING_EFFORTS),
      wire: z.string().nullable(),
    }),
  ),
});

const connectionViewSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  authMethod: z.enum(AUTH_METHODS),
  status: z.enum(CONNECTION_STATUSES),
  modelAllowList: z.array(z.string()).nullable(),
  cloudConfig: z.record(z.string(), z.string()),
  identitySummary: z.string().nullable(),
  credentialVersion: z.number().int(),
  hasCredential: z.boolean(),
  expiresAt: isoDate.nullable(),
  lastVerifiedAt: isoDate.nullable(),
  disconnectedAt: isoDate.nullable(),
  createdAt: isoDate,
  updatedAt: isoDate,
});

export const providerViewSchema = z.object({
  id: z.string(),
  templateKey: z.string().nullable(),
  templateVersion: z.string().nullable(),
  displayName: z.string(),
  protocol: z.enum(MODEL_PROTOCOLS).nullable(),
  baseUrl: z.string().nullable(),
  config: z.record(z.string(), z.unknown()),
  credentialHeaderNames: z.array(z.string()),
  configVersion: z.number().int(),
  connections: z.array(connectionViewSchema),
  createdAt: isoDate,
  updatedAt: isoDate,
});

export const providerListSchema = z.object({
  items: z.array(providerViewSchema),
  nextCursor: z.string().nullable(),
});

export const connectionViewResponseSchema = connectionViewSchema;

export const modelViewSchema = z.object({
  id: z.string(),
  providerId: z.string(),
  wireModelId: z.string(),
  displayName: z.string(),
  protocol: z.enum(MODEL_PROTOCOLS),
  capabilities: capabilitiesSchema,
  thinking: thinkingSchema,
  contextWindow: z.number().int().nullable(),
  maxOutputTokens: z.number().int().nullable(),
  templateModelId: z.string().nullable(),
  catalogVersion: z.string().nullable(),
  configVersion: z.number().int(),
  createdAt: isoDate,
  updatedAt: isoDate,
});

export const modelListSchema = z.object({
  items: z.array(modelViewSchema),
  nextCursor: z.string().nullable(),
});

const oauthInfoSchema = z
  .object({
    name: z.string(),
    isSubscription: z.boolean(),
    loginLabel: z.string().optional(),
    signedInLabel: z.string().optional(),
  })
  .nullable();

const catalogTemplateSummarySchema = z.object({
  key: z.string(),
  name: z.string(),
  defaultBaseUrl: z.string().nullable(),
  apiKey: z.boolean(),
  oauth: oauthInfoSchema,
  authMethods: z.array(z.enum(AUTH_METHODS)),
  modelCount: z.number().int(),
  catalogVersion: z.string(),
});

export const catalogListSchema = z.object({
  items: z.array(catalogTemplateSummarySchema),
  nextCursor: z.string().nullable(),
});

const catalogEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  protocol: z.enum(MODEL_PROTOCOLS),
  capabilities: capabilitiesSchema,
  thinking: thinkingSchema,
  contextWindow: z.number().int().nullable(),
  maxOutputTokens: z.number().int().nullable(),
});

export const catalogTemplateDetailSchema = catalogTemplateSummarySchema.extend({
  authOptions: z.array(
    z.object({
      method: z.enum(AUTH_METHODS),
      label: z.string(),
      secretFields: z.array(z.string()),
      configFields: z.array(z.string()),
    }),
  ),
  configFields: z.array(z.string()),
  models: z.array(catalogEntrySchema),
});

export const selectionViewSchema = z.object({
  modelId: z.string().nullable(),
  reasoningEffort: z.enum(THINKING_EFFORTS).nullable(),
  configVersion: z.number().int().nullable(),
  updatedAt: isoDate.nullable(),
});

export const deletedModelResourceSchema = z.object({
  deleted: z.literal(true).meta({ example: true }),
});

export const discoveryResultSchema = z.object({
  supported: z.boolean(),
  ok: z.boolean(),
  classification: z.string().nullable(),
  items: z.array(
    z.object({
      id: z.string(),
      displayName: z.string().nullable(),
    }),
  ),
  nextCursor: z.string().nullable(),
});

export const providerTestResultSchema = z.object({
  ok: z.boolean(),
  classification: z.string(),
  checked: z.enum(['catalog', 'models', 'none']),
  modelCount: z.number().int().nullable(),
});

export const configuredModelTestResultSchema = z.object({
  ok: z.boolean(),
  classification: z.string(),
  latencyMs: z.number().int(),
  providerName: z.string().nullable(),
  modelId: z.string().nullable(),
  modelName: z.string().nullable(),
});

export const oauthUnavailableSchema = z.object({
  available: z.literal(false).meta({ example: false }),
  reason: z.literal('oauth_not_supported'),
  connectionId: z.string().meta({ example: 'conn_9f2c1e4a7b8d4c6e' }),
});

export const oauthAttemptReservedSchema = z.object({
  attemptId: z.string().meta({ example: 'oauth_9f2c1e4a7b8d4c6e' }),
  status: z.string(),
  available: z.literal(false).meta({ example: false }),
  reason: z.literal('oauth_not_supported'),
});
