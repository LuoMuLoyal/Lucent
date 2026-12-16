import { z } from 'zod';
import {
  AUTH_METHODS,
  INPUT_MODALITIES,
  MODEL_PROTOCOLS,
  STRUCTURED_OUTPUT_MODES,
  THINKING_EFFORTS,
} from '../../../domain/shared/model-values.js';

const LIMIT_MAX = 100;
const CURSOR_MAX = 1024;
const NAME_MAX = 120;
const WIRE_ID_MAX = 200;
const SECRET_MAX = 16_384;
const SERVICE_ACCOUNT_JSON_MAX = 65_536;
const HEADER_MAX = 64;
const HEADER_VALUE_MAX = 8192;
const HEADERS_MAX = 20;
const MODELS_MAX = 200;
const ALLOW_LIST_MAX = 200;
const SCOPES_MAX = 50;
const TOKEN_LIMIT_MAX = 100_000_000;
const TEMPLATE_KEY_MAX = 80;
const LIST_DEFAULT = 50;

export const pageQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(LIMIT_MAX)
      .optional()
      .describe(
        `Page size, defaults to ${String(LIST_DEFAULT)} and capped at ${String(LIMIT_MAX)}.`,
      ),
    cursor: z
      .string()
      .min(1)
      .max(CURSOR_MAX)
      .optional()
      .describe('Opaque cursor returned by the previous page.'),
  })
  .strict();

export type PageQueryDto = z.infer<typeof pageQuerySchema>;

export const catalogQuerySchema = z
  .object({
    q: z.string().max(NAME_MAX).optional(),
    limit: z.coerce.number().int().min(1).max(LIMIT_MAX).optional(),
    cursor: z.string().min(1).max(TEMPLATE_KEY_MAX).optional(),
  })
  .strict();

export type CatalogQueryDto = z.infer<typeof catalogQuerySchema>;

const optionalSecret = (max = SECRET_MAX) =>
  z.string().min(1).max(max).optional();

export const credentialInputSchema = z
  .object({
    apiKey: optionalSecret(),
    headers: z
      .record(
        z.string().min(1).max(HEADER_MAX),
        z.string().max(HEADER_VALUE_MAX),
      )
      .refine((value) => Object.keys(value).length <= HEADERS_MAX, {
        message: `At most ${String(HEADERS_MAX)} headers.`,
      })
      .optional(),
    accessToken: optionalSecret(65_536),
    refreshToken: optionalSecret(65_536),
    tokenType: z.string().max(64).optional(),
    idToken: optionalSecret(65_536),
    clientId: z.string().min(1).max(512).optional(),
    clientSecret: optionalSecret(),
    accessKeyId: z.string().min(1).max(512).optional(),
    secretAccessKey: optionalSecret(),
    sessionToken: optionalSecret(65_536),
    serviceAccountJson: optionalSecret(SERVICE_ACCOUNT_JSON_MAX),
    profileName: z.string().min(1).max(256).optional(),
    roleArn: z.string().min(1).max(2048).optional(),
    externalId: z.string().min(1).max(1024).optional(),
    webIdentityToken: optionalSecret(65_536),
    federationToken: optionalSecret(65_536),
    subjectToken: optionalSecret(65_536),
    tenantId: z.string().min(1).max(512).optional(),
    clientAssertion: optionalSecret(65_536),
    expiresAt: z.number().optional(),
    sourceAccessKeyId: z.string().min(1).max(512).optional(),
    sourceSecretAccessKey: optionalSecret(),
    sourceSessionToken: optionalSecret(65_536),
    sourceRefreshToken: optionalSecret(65_536),
    sourceClientId: z.string().min(1).max(512).optional(),
    sourceClientSecret: optionalSecret(),
  })
  .strict();

export type CredentialInputDto = z.infer<typeof credentialInputSchema>;

export const cloudConfigSchema = z
  .object({
    region: z.string().min(1).max(1024).optional(),
    project: z.string().min(1).max(1024).optional(),
    location: z.string().min(1).max(1024).optional(),
    accountId: z.string().min(1).max(1024).optional(),
    gatewayId: z.string().min(1).max(1024).optional(),
    roleArn: z.string().min(1).max(1024).optional(),
    externalId: z.string().min(1).max(1024).optional(),
    sessionName: z.string().min(1).max(1024).optional(),
    audience: z.string().min(1).max(1024).optional(),
    issuer: z.string().min(1).max(1024).optional(),
    workspaceId: z.string().min(1).max(1024).optional(),
    tenantId: z.string().min(1).max(1024).optional(),
    resourceEndpoint: z.string().min(1).max(1024).optional(),
  })
  .strict();

export const providerConfigSchema = z
  .object({
    region: z.string().min(1).max(512).optional(),
    project: z.string().min(1).max(512).optional(),
    location: z.string().min(1).max(512).optional(),
    accountId: z.string().min(1).max(512).optional(),
    gatewayId: z.string().min(1).max(512).optional(),
    roleArn: z.string().min(1).max(512).optional(),
    externalId: z.string().min(1).max(512).optional(),
    tenantId: z.string().min(1).max(512).optional(),
    resourceEndpoint: z.string().min(1).max(512).optional(),
    deploymentMap: z
      .record(z.string().min(1).max(200), z.string().min(1).max(200))
      .optional(),
    apiVersion: z.string().min(1).max(512).optional(),
    organization: z.string().min(1).max(512).optional(),
    profile: z.string().min(1).max(512).optional(),
    issuer: z.string().min(1).max(512).optional(),
    audience: z.string().min(1).max(512).optional(),
  })
  .strict();

const capabilitiesSchema = z
  .object({
    input: z.array(z.enum(INPUT_MODALITIES)).min(1).max(2),
    toolUse: z.boolean(),
    structuredOutput: z.enum(STRUCTURED_OUTPUT_MODES),
  })
  .strict();

const thinkingLevelSchema = z
  .object({
    effort: z.enum(THINKING_EFFORTS),
    wire: z.string().max(120).nullable(),
  })
  .strict();

const thinkingSchema = z
  .object({
    supported: z.boolean(),
    defaultEffort: z.enum(THINKING_EFFORTS).nullable(),
    levels: z.array(thinkingLevelSchema).max(THINKING_EFFORTS.length),
  })
  .strict();

const tokenLimit = z.number().int().min(1).max(TOKEN_LIMIT_MAX).nullable();

export const modelInputSchema = z
  .object({
    wireModelId: z.string().min(1).max(WIRE_ID_MAX),
    displayName: z.string().min(1).max(NAME_MAX).optional(),
    protocol: z.enum(MODEL_PROTOCOLS).optional(),
    capabilities: capabilitiesSchema.optional(),
    thinking: thinkingSchema.optional(),
    contextWindow: tokenLimit.optional(),
    maxOutputTokens: tokenLimit.optional(),
    templateModelId: z.string().max(WIRE_ID_MAX).nullable().optional(),
  })
  .strict();

export type ModelInputDto = z.infer<typeof modelInputSchema>;

export const createConnectionSchema = z
  .object({
    displayName: z.string().min(1).max(NAME_MAX).optional(),
    authMethod: z.enum(AUTH_METHODS),
    modelAllowList: z
      .array(z.string().min(1).max(WIRE_ID_MAX))
      .max(ALLOW_LIST_MAX)
      .nullable()
      .optional(),
    cloudConfig: cloudConfigSchema.optional(),
    credential: credentialInputSchema.optional(),
  })
  .strict();

export type CreateConnectionDto = z.infer<typeof createConnectionSchema>;

export const patchConnectionSchema = z
  .object({
    displayName: z.string().min(1).max(NAME_MAX).optional(),
    authMethod: z.enum(AUTH_METHODS).optional(),
    modelAllowList: z
      .array(z.string().min(1).max(WIRE_ID_MAX))
      .max(ALLOW_LIST_MAX)
      .nullable()
      .optional(),
    cloudConfig: cloudConfigSchema.optional(),
    credential: credentialInputSchema.optional(),
    clearCredential: z.boolean().optional(),
  })
  .strict();

export type PatchConnectionDto = z.infer<typeof patchConnectionSchema>;

export const createProviderSchema = z
  .object({
    templateKey: z.string().min(1).max(TEMPLATE_KEY_MAX).nullable().optional(),
    displayName: z.string().min(1).max(NAME_MAX).optional(),
    protocol: z.enum(MODEL_PROTOCOLS).nullable().optional(),
    baseUrl: z.string().min(1).max(2048).nullable().optional(),
    config: providerConfigSchema.optional(),
    credentialHeaderNames: z
      .array(z.string().min(1).max(HEADER_MAX))
      .max(HEADERS_MAX)
      .optional(),
    models: z.array(modelInputSchema).max(MODELS_MAX).optional(),
    connection: createConnectionSchema.optional(),
  })
  .strict();

export type CreateProviderDto = z.infer<typeof createProviderSchema>;

export const patchProviderSchema = z
  .object({
    displayName: z.string().min(1).max(NAME_MAX).optional(),
    protocol: z.enum(MODEL_PROTOCOLS).nullable().optional(),
    baseUrl: z.string().min(1).max(2048).nullable().optional(),
    config: providerConfigSchema.optional(),
    credentialHeaderNames: z
      .array(z.string().min(1).max(HEADER_MAX))
      .max(HEADERS_MAX)
      .optional(),
  })
  .strict();

export type PatchProviderDto = z.infer<typeof patchProviderSchema>;

export const createModelSchema = modelInputSchema.extend({
  providerId: z.uuid(),
});

export type CreateModelDto = z.infer<typeof createModelSchema>;

export const patchModelSchema = z
  .object({
    wireModelId: z.string().min(1).max(WIRE_ID_MAX).optional(),
    displayName: z.string().min(1).max(NAME_MAX).optional(),
    protocol: z.enum(MODEL_PROTOCOLS).optional(),
    capabilities: capabilitiesSchema.optional(),
    thinking: thinkingSchema.optional(),
    contextWindow: tokenLimit.optional(),
    maxOutputTokens: tokenLimit.optional(),
  })
  .strict();

export type PatchModelDto = z.infer<typeof patchModelSchema>;

export const putSelectionSchema = z
  .object({
    modelId: z.uuid().nullable(),
    reasoningEffort: z.enum(THINKING_EFFORTS).nullable(),
  })
  .strict();

export type PutSelectionDto = z.infer<typeof putSelectionSchema>;

export const connectionOAuthScopesSchema = z
  .object({
    scopes: z.array(z.string().min(1).max(200)).max(SCOPES_MAX).optional(),
  })
  .strict();

export type ConnectionOAuthScopesDto = z.infer<
  typeof connectionOAuthScopesSchema
>;

export const discoverModelsSchema = z
  .object({
    baseUrl: z.string().min(1).max(2048),
    protocol: z.enum(MODEL_PROTOCOLS),
    apiKey: optionalSecret(),
    headers: z
      .record(
        z.string().min(1).max(HEADER_MAX),
        z.string().max(HEADER_VALUE_MAX),
      )
      .refine((value) => Object.keys(value).length <= HEADERS_MAX, {
        message: `At most ${String(HEADERS_MAX)} headers.`,
      })
      .optional(),
    cursor: z.string().min(1).max(CURSOR_MAX).optional(),
  })
  .strict();

export type DiscoverModelsDto = z.infer<typeof discoverModelsSchema>;
