import { z } from 'zod';

// Bounds are named so the schema reads as field sizes, not stray numbers.
const HEADER_NAME_MAX = 64;
const HEADER_VALUE_MAX = 500;
const NAME_MAX = 80;
const TOOL_NAME_MAX = 80;
const ALLOW_LIST_MAX = 50;
const PAGE_SIZE_MAX = 100;
const CATALOG_ID_MAX = 64;
const SECRET_MAX = 4096;
const DISPLAY_NAME_MAX = 80;
const URL_MAX = 2000;
const CLIENT_ID_MAX = 256;
const SCOPE_MAX = 128;
const SCOPES_MAX = 20;
const SERVERS_PER_IMPORT_MAX = 20;
const OAUTH_CODE_MAX = 2048;
const OAUTH_STATE_MAX = 256;
const SKILL_DESCRIPTION_MAX = 500;
const SKILL_BODY_MAX = 32_000;
const TIMEOUT_MIN_MS = 1_000;
const TIMEOUT_MAX_MS = 120_000;
const LAST_ERROR_MAX = 500;

const slugSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/)
  .describe('Tool-name prefix, unique per user.');

const headerSchema = z
  .record(z.string().max(HEADER_NAME_MAX), z.string().max(HEADER_VALUE_MAX))
  .describe('Non-secret request headers.');

const allowListSchema = z
  .array(z.string().min(1).max(TOOL_NAME_MAX))
  .max(ALLOW_LIST_MAX)
  .nullable();

const timeoutMsSchema = z
  .number()
  .int()
  .min(TIMEOUT_MIN_MS)
  .max(TIMEOUT_MAX_MS)
  .nullable();

const connectorStatusSchema = z.enum([
  'ready',
  'unreachable',
  'auth_expired',
  'needs_auth',
]);

/**
 * Accepts Claude / Cursor / Kimi / OpenCode remote shapes plus stray stdio
 * fields. The service classifies each entry; stdio-only rows land in
 * `rejected` instead of failing the whole import.
 */
const importServerEntrySchema = z
  .object({
    url: z.string().min(1).max(URL_MAX).optional(),
    headers: headerSchema.optional(),
    transport: z.enum(['streamable-http', 'sse']).optional(),
    type: z
      .enum(['http', 'sse', 'streamable-http', 'stdio', 'local', 'remote'])
      .optional(),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
  })
  .loose();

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

export const createConnectorSchema = z
  .object({
    catalogId: z.string().min(1).max(CATALOG_ID_MAX).optional(),
    token: z.string().min(1).max(SECRET_MAX).optional(),
    slug: slugSchema.optional(),
    displayName: z.string().min(1).max(DISPLAY_NAME_MAX).optional(),
    url: z.string().min(1).max(URL_MAX).optional(),
    transport: z.enum(['streamable-http', 'sse']).optional(),
    authMode: z.enum(['none', 'token', 'oauth']).optional(),
    tokenIn: z.enum(['header', 'query']).optional(),
    tokenName: z.string().min(1).max(CATALOG_ID_MAX).optional(),
    staticHeaders: headerSchema.optional(),
    toolAllowList: allowListSchema.optional(),
    toolDenyList: allowListSchema.optional(),
    requireConfirm: z.boolean().optional(),
    timeoutMs: timeoutMsSchema.optional(),
    oauthAuthorizationUrl: z.string().min(1).max(URL_MAX).optional(),
    oauthTokenUrl: z.string().min(1).max(URL_MAX).optional(),
    oauthClientId: z.string().min(1).max(CLIENT_ID_MAX).optional(),
    oauthClientSecret: z.string().min(1).max(SECRET_MAX).optional(),
    oauthScopes: z
      .array(z.string().min(1).max(SCOPE_MAX))
      .max(SCOPES_MAX)
      .optional(),
    oauthResource: z.string().min(1).max(URL_MAX).optional(),
  })
  .strict();

export type CreateConnectorDto = z.infer<typeof createConnectorSchema>;

export const importConnectorsSchema = z
  .object({
    mcpServers: z
      .record(z.string().min(1).max(CATALOG_ID_MAX), importServerEntrySchema)
      .refine(
        (servers) => Object.keys(servers).length <= SERVERS_PER_IMPORT_MAX,
        {
          message: 'At most 20 servers can be imported at once.',
        },
      ),
  })
  .strict();

export type ImportConnectorsDto = z.infer<typeof importConnectorsSchema>;

export const patchConnectorSchema = z
  .object({
    displayName: z.string().min(1).max(DISPLAY_NAME_MAX).optional(),
    enabled: z.boolean().optional(),
    toolAllowList: allowListSchema.optional(),
    toolDenyList: allowListSchema.optional(),
    requireConfirm: z.boolean().optional(),
    url: z.string().min(1).max(URL_MAX).optional(),
    transport: z.enum(['streamable-http', 'sse']).optional(),
    timeoutMs: timeoutMsSchema.optional(),
    token: z.string().min(1).max(SECRET_MAX).optional(),
  })
  .strict();

export type PatchConnectorDto = z.infer<typeof patchConnectorSchema>;

export const oauthStartSchema = z
  .object({
    connectorId: z.uuid(),
    callbackUri: z.string().min(1).max(URL_MAX),
  })
  .strict();

export type OauthStartDto = z.infer<typeof oauthStartSchema>;

export const oauthCompleteSchema = z
  .object({
    code: z.string().min(1).max(OAUTH_CODE_MAX),
    state: z.string().min(1).max(OAUTH_STATE_MAX),
  })
  .strict();

export type OauthCompleteDto = z.infer<typeof oauthCompleteSchema>;

export const oauthCallbackQuerySchema = z
  .object({
    code: z.string().min(1).max(OAUTH_CODE_MAX),
    state: z.string().min(1).max(OAUTH_STATE_MAX),
  })
  .strict();

export type OauthCallbackQueryDto = z.infer<typeof oauthCallbackQuerySchema>;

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

export const connectorViewSchema = z.object({
  id: z.string().meta({ example: '0f4d3c1a-8b7e-4a2f-9c6d-5e3b1a2c4d6e' }),
  slug: z.string().meta({ example: 'notes' }),
  displayName: z.string().meta({ example: 'Notes' }),
  kind: z.literal('mcp'),
  transport: z
    .enum(['streamable-http', 'sse'])
    .meta({ example: 'streamable-http' }),
  url: z.string().meta({ example: 'https://mcp.example.com/mcp' }),
  authMode: z.enum(['none', 'token', 'oauth']).meta({ example: 'token' }),
  enabled: z.boolean().meta({ example: true }),
  toolAllowList: z
    .array(z.string())
    .nullable()
    .meta({ example: ['create_note'] }),
  toolDenyList: z
    .array(z.string())
    .nullable()
    .meta({ example: ['dangerous_tool'] }),
  requireConfirm: z.boolean().meta({ example: false }),
  timeoutMs: z.number().int().nullable().meta({ example: 10_000 }),
  hasCredential: z.boolean().meta({ example: true }),
  status: connectorStatusSchema.meta({ example: 'ready' }),
  lastError: z.string().max(LAST_ERROR_MAX).nullable().meta({ example: null }),
  lastProbedAt: z
    .string()
    .nullable()
    .meta({ example: '2026-12-13T04:00:00.000Z' }),
  createdAt: z.string().meta({ example: '2026-12-03T04:00:00.000Z' }),
  updatedAt: z.string().meta({ example: '2026-12-03T04:00:00.000Z' }),
});

export const connectorListSchema = z.object({
  items: z.array(connectorViewSchema),
});

export const connectorImportResultSchema = z.object({
  items: z.array(connectorViewSchema),
  rejected: z.array(
    z.object({
      name: z.string().meta({ example: 'playwright' }),
      reason: z
        .string()
        .meta({ example: 'Lucent only supports remote URL MCP servers.' }),
    }),
  ),
});

export const connectorProbeSchema = z.object({
  ok: z.boolean().meta({ example: true }),
  status: connectorStatusSchema.meta({ example: 'ready' }),
  toolCount: z.number().int().meta({ example: 3 }),
  error: z.string().nullable().meta({ example: null }),
  toolsPreserved: z.boolean().meta({ example: false }),
  connector: connectorViewSchema,
});

export const connectorExportSchema = z.object({
  mcpServers: z.record(
    z.string(),
    z.object({
      url: z.string().meta({ example: 'https://mcp.example.com/mcp' }),
      transport: z
        .enum(['streamable-http', 'sse'])
        .optional()
        .meta({ example: 'streamable-http' }),
    }),
  ),
});

export const connectorCatalogSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().meta({ example: 'amap' }),
      slug: z.string().meta({ example: 'amap' }),
      displayName: z.string().meta({ example: '高德地图' }),
      description: z.string().meta({ example: '地图、天气与路径规划' }),
      transport: z
        .enum(['streamable-http', 'sse'])
        .meta({ example: 'streamable-http' }),
      url: z.string().meta({ example: 'https://mcp.amap.com/mcp' }),
      authMode: z.enum(['none', 'token', 'oauth']).meta({ example: 'token' }),
      tokenIn: z.enum(['header', 'query']).meta({ example: 'query' }),
      tokenName: z.string().meta({ example: 'key' }),
    }),
  ),
});

export const connectorToolsSchema = z.object({
  tools: z.array(
    z.object({
      name: z.string().meta({ example: 'maps_weather' }),
      description: z.string().meta({ example: '查询指定城市的天气' }),
      enabled: z.boolean().meta({ example: true }),
    }),
  ),
});

export const deletedSchema = z.object({
  deleted: z.literal(true).meta({ example: true }),
});

export const oauthStartResponseSchema = z.object({
  authorizationUrl: z
    .string()
    .meta({ example: 'https://auth.example.com/authorize?response_type=code' }),
  state: z.string().meta({ example: 'tK3n0Vd8Yb2Qr4Xs7Lc1Aw9Ze6' }),
});

export const oauthCompleteResponseSchema = z.object({
  connected: z.literal(true).meta({ example: true }),
  connectorId: z
    .string()
    .meta({ example: '0f4d3c1a-8b7e-4a2f-9c6d-5e3b1a2c4d6e' }),
});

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
