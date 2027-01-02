import { z } from 'zod';

const localizedStringSchema = z
  .record(z.string(), z.string())
  .describe('Locale → display string map.');

const permissionSchema = z
  .object({
    scope: z.string().meta({ example: 'medicine.read' }),
    resources: z.array(z.string()).optional(),
    reason: z.string().meta({ example: '加载用药安全提示文案' }),
  })
  .describe('Permission disclosed at install time.');

const pluginComponentSchema = z
  .object({
    id: z.string().meta({ example: 'daily.greeting' }),
    surfaces: z.array(z.string()).optional(),
    sizes: z.array(z.enum(['compact', 'regular', 'wide'])).optional(),
    render: z.record(z.string(), z.unknown()).optional(),
    configSchema: z.string().optional(),
    data: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .describe('One component contributed by a builtin/declarative plugin.');

const pluginLayoutTemplateSchema = z.object({
  id: z.string(),
  surface: z.string(),
  path: z.string(),
  isDefault: z.boolean().optional(),
});

const pluginSkillSchema = z.object({ path: z.string() });

const pluginConnectorSchema = z.object({
  slug: z.string(),
  displayName: z.string(),
  url: z.string(),
  authMode: z.enum(['none', 'token', 'oauth']),
  transport: z.enum(['streamableHttp', 'sse']).optional(),
});

const pluginToolSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.record(z.string(), z.unknown()),
});

const pluginRuleSchema = z.object({
  id: z.string().optional(),
  path: z.string().optional(),
  ruleIds: z.array(z.string()).optional(),
});

const pluginSettingOptionSchema = z.object({
  value: z.string(),
  label: localizedStringSchema,
});

const pluginSettingSchema = z.object({
  key: z.string(),
  type: z.enum(['boolean', 'string', 'number', 'select']),
  title: localizedStringSchema,
  description: localizedStringSchema.optional(),
  defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
  options: z.array(pluginSettingOptionSchema).optional(),
});

const pluginAssetSchema = z.object({
  id: z.string(),
  path: z.string(),
  kind: z.string().optional(),
  sha256: z.string().optional(),
});

const pluginTabSchema = z.object({
  id: z.string(),
  path: z.string(),
  title: localizedStringSchema,
  group: localizedStringSchema.optional(),
  icon: z.string().optional(),
  order: z.number().int().optional(),
  defaultVisible: z.boolean().optional(),
  special: z.boolean().optional(),
  public: z.boolean().optional(),
});

const pluginServiceSchema = z.object({
  id: z.string(),
  title: localizedStringSchema,
  description: localizedStringSchema.optional(),
});

const pluginRouteSchema = z.object({
  id: z.string(),
  path: z.string(),
  title: localizedStringSchema,
  description: localizedStringSchema.optional(),
  component: z.string(),
  public: z.boolean().optional(),
});

const pluginActionSchema = z.object({
  id: z.string(),
  title: localizedStringSchema,
  description: localizedStringSchema.optional(),
});

export const pluginManifestContributionsSchema = z
  .object({
    components: z.array(pluginComponentSchema),
    layoutTemplates: z.array(pluginLayoutTemplateSchema),
    skills: z.array(pluginSkillSchema),
    connectors: z.array(pluginConnectorSchema),
    tools: z.array(pluginToolSchema),
    rules: z.array(pluginRuleSchema),
    settings: z.array(pluginSettingSchema),
    models: z.array(z.record(z.string(), z.unknown())),
    assets: z.array(pluginAssetSchema),
    tabs: z.array(pluginTabSchema),
    services: z.array(pluginServiceSchema),
    routes: z.array(pluginRouteSchema),
    actions: z.array(pluginActionSchema),
  })
  .describe('Full manifest contributes block resolved by Lucent.');

const pluginDependencySchema = z.object({
  plugins: z.array(z.string()),
});

export const pluginNetworkDeclarationSchema = z
  .object({ allowedDomains: z.array(z.string()) })
  .describe('Network domains declared by the plugin manifest.');

export const pluginDirectoryItemSchema = z
  .object({
    id: z.string().meta({ example: 'luminous.safety-tip' }),
    name: localizedStringSchema,
    description: localizedStringSchema.optional(),
    publisher: z.string().meta({ example: 'luminous' }),
    tier: z.enum(['official', 'community', 'private']),
    kind: z.enum(['builtin', 'declarative', 'server']),
    version: z.string().meta({ example: '1.0.0' }),
    minAppVersion: z.string().meta({ example: '0.1.0' }),
    pluginApi: z.string().meta({ example: '^1' }),
    path: z.string().meta({ example: 'plugins/luminous.safety-tip/' }),
    sha256: z.string().optional(),
    signature: z.string().optional(),
    permissions: z.array(permissionSchema),
    removable: z.boolean(),
    safetyCritical: z.boolean(),
    defaultEnabled: z.boolean(),
    network: pluginNetworkDeclarationSchema,
    contributions: pluginManifestContributionsSchema,
    dependencies: pluginDependencySchema,
  })
  .describe('One directory entry after appVersion / pluginApi filtering.');

export const pluginDirectoryResponseSchema = z
  .object({
    items: z.array(pluginDirectoryItemSchema),
    blocked: z
      .array(
        z.object({
          id: z.string(),
          versions: z.string(),
          reason: z.string(),
        }),
      )
      .describe('Blocked id/version ranges the client must refuse to enable.'),
  })
  .describe('Official plugin directory filtered for the calling app version.');

export type PluginDirectoryResponseDto = z.infer<
  typeof pluginDirectoryResponseSchema
>;

export const pluginInstallResponseSchema = z
  .object({
    pluginId: z.string().meta({ example: 'luminous.ocr' }),
    version: z.string().meta({ example: '1.0.0' }),
    enabled: z.boolean().meta({ example: true }),
    revision: z
      .number()
      .int()
      .describe('Optimistic-concurrency token; send back as ifVersion.')
      .meta({ example: 1 }),
    updatedAt: z
      .string()
      .describe('ISO-8601 timestamp of the last write.')
      .meta({ example: '2026-12-17T00:00:00.000Z' }),
  })
  .describe('One user plugin install/enable record.');

export type PluginInstallResponseDto = z.infer<
  typeof pluginInstallResponseSchema
>;

export const pluginInstallListResponseSchema = z
  .object({
    items: z.array(pluginInstallResponseSchema),
  })
  .describe('All plugin install rows for the authenticated user.');

export type PluginInstallListResponseDto = z.infer<
  typeof pluginInstallListResponseSchema
>;
