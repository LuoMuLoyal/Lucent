import {
  findBuiltinCatalogModel,
  getBuiltinCatalog,
  getBuiltinCatalogProvider,
  type CatalogModel,
  type CatalogProvider,
} from '../../../../llm-runtime/catalog/catalog.js';
import {
  THINKING_EFFORTS,
  type ModelAuthMethod,
  type ModelCapabilities,
  type ModelProtocol,
  type ThinkingConfig,
  type ThinkingEffort,
} from '../../domain/shared/model-values.js';

const CLOUD_AUTH_METHODS: Readonly<Record<string, readonly ModelAuthMethod[]>> =
  {
    'amazon-bedrock': [
      'aws_access_key',
      'aws_profile',
      'aws_assume_role',
      'aws_web_identity',
      'aws_instance_identity',
    ],
    'google-vertex': [
      'gcp_service_account',
      'gcp_adc',
      'gcp_workload_identity',
      'api_key',
    ],
    azure: ['azure_api_key', 'azure_identity'],
    'cloudflare-ai-gateway': ['cloudflare_token'],
    'cloudflare-workers-ai': ['cloudflare_token'],
  };

const CLOUD_CONFIG_FIELDS: Readonly<Record<string, readonly string[]>> = {
  'amazon-bedrock': [
    'region',
    'roleArn',
    'externalId',
    'profile',
    'issuer',
    'audience',
  ],
  'google-vertex': ['project', 'location'],
  azure: ['resourceEndpoint', 'deploymentMap', 'tenantId', 'apiVersion'],
  'cloudflare-ai-gateway': ['accountId', 'gatewayId'],
  'cloudflare-workers-ai': ['accountId'],
};

export interface TemplateAuthOption {
  readonly method: ModelAuthMethod;
  readonly label: string;
  readonly secretFields: readonly string[];
  readonly configFields: readonly string[];
}

export interface CatalogTemplateSummary {
  readonly key: string;
  readonly name: string;
  readonly defaultBaseUrl: string | null;
  readonly apiKey: boolean;
  readonly oauth: CatalogProvider['oauth'];
  readonly authMethods: readonly ModelAuthMethod[];
  readonly modelCount: number;
  readonly catalogVersion: string;
}

export interface CatalogTemplateDetail extends CatalogTemplateSummary {
  readonly authOptions: readonly TemplateAuthOption[];
  readonly configFields: readonly string[];
  readonly models: readonly CatalogEntry[];
}

export interface CatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly protocol: ModelProtocol;
  readonly capabilities: ModelCapabilities;
  readonly thinking: ThinkingConfig;
  readonly contextWindow: number | null;
  readonly maxOutputTokens: number | null;
}

export function catalogVersion(): string {
  const source = getBuiltinCatalog().source;
  return `${source.package}@${source.version}`;
}

function authMethodsFor(provider: CatalogProvider): ModelAuthMethod[] {
  const curated = CLOUD_AUTH_METHODS[provider.key];
  if (curated != null) return [...curated];
  const methods: ModelAuthMethod[] = [];
  if (provider.oauth != null) methods.push('oauth');
  if (provider.apiKey) methods.push('api_key');
  return methods;
}

function authOptionsFor(
  provider: CatalogProvider,
  methods: readonly ModelAuthMethod[],
): TemplateAuthOption[] {
  const configFields = CLOUD_CONFIG_FIELDS[provider.key] ?? [];
  return methods.map((method) => {
    if (method === 'oauth') {
      return {
        method,
        label: provider.oauth?.loginLabel ?? provider.oauth?.name ?? 'OAuth',
        secretFields: [],
        configFields: [],
      };
    }
    if (provider.oauth == null && method === 'api_key') {
      return {
        method,
        label: 'API key',
        secretFields: ['apiKey'],
        configFields: [],
      };
    }
    if (method === 'api_key') {
      return {
        method,
        label: 'API key',
        secretFields: ['apiKey'],
        configFields: [],
      };
    }
    return {
      method,
      label: method.replaceAll('_', ' '),
      secretFields: ['payload'],
      configFields,
    };
  });
}

export function capabilitiesFromCatalogModel(
  model: CatalogModel,
): ModelCapabilities {
  const input = ['text'];
  if (model.input.includes('image')) input.push('image');
  return {
    input: input as ModelCapabilities['input'],
    toolUse: true,
    structuredOutput: 'native',
  };
}

export function thinkingFromCatalogModel(model: CatalogModel): ThinkingConfig {
  if (!model.reasoning) {
    return { supported: false, defaultEffort: null, levels: [] };
  }
  const map = model.thinkingLevelMap ?? {};
  const levels: ThinkingConfig['levels'][number][] = [];
  for (const effort of THINKING_EFFORTS) {
    const mapped = map[effort];
    if (effort === 'off') {
      if (typeof mapped === 'string') levels.push({ effort, wire: mapped });
      continue;
    }
    if (effort === 'xhigh' || effort === 'max') {
      if (typeof mapped === 'string') levels.push({ effort, wire: mapped });
      continue;
    }
    if (mapped === null) continue;
    levels.push({
      effort,
      wire: typeof mapped === 'string' ? mapped : effort,
    });
  }
  if (levels.length === 0) {
    return { supported: false, defaultEffort: null, levels: [] };
  }
  return { supported: true, defaultEffort: null, levels };
}

export function catalogEntryFromModel(model: CatalogModel): CatalogEntry {
  return {
    id: model.id,
    name: model.name,
    protocol: model.api as ModelProtocol,
    capabilities: capabilitiesFromCatalogModel(model),
    thinking: thinkingFromCatalogModel(model),
    contextWindow: model.contextWindow,
    maxOutputTokens: model.maxTokens,
  };
}

function summaryOf(provider: CatalogProvider): CatalogTemplateSummary {
  const methods = authMethodsFor(provider);
  return {
    key: provider.key,
    name: provider.name,
    defaultBaseUrl: provider.baseUrl,
    apiKey: provider.apiKey,
    oauth: provider.oauth,
    authMethods: methods,
    modelCount: provider.models.length,
    catalogVersion: catalogVersion(),
  };
}

export function listCatalogTemplates(query: {
  readonly q: string | null;
  readonly cursor: string | null;
  readonly limit: number;
}): {
  readonly items: readonly CatalogTemplateSummary[];
  readonly nextCursor: string | null;
} {
  const all = getBuiltinCatalog().providers;
  const needle = query.q?.trim().toLowerCase() ?? '';
  const filtered =
    needle.length === 0
      ? all
      : all.filter(
          (provider) =>
            provider.key.toLowerCase().includes(needle) ||
            provider.name.toLowerCase().includes(needle),
        );
  const sorted = [...filtered].sort((a, b) => a.key.localeCompare(b.key));
  const cursor = query.cursor;
  const startIndex =
    cursor == null ? 0 : sorted.findIndex((item) => item.key > cursor);
  const from = cursor == null ? 0 : startIndex < 0 ? sorted.length : startIndex;
  const page = sorted.slice(from, from + query.limit);
  const last = page[page.length - 1];
  const hasMore = from + query.limit < sorted.length;
  return {
    items: page.map(summaryOf),
    nextCursor: hasMore && last != null ? last.key : null,
  };
}

export function getCatalogTemplateDetail(
  key: string,
): CatalogTemplateDetail | null {
  const provider = getBuiltinCatalogProvider(key);
  if (provider == null) return null;
  const methods = authMethodsFor(provider);
  return {
    ...summaryOf(provider),
    authOptions: authOptionsFor(provider, methods),
    configFields: CLOUD_CONFIG_FIELDS[key] ?? [],
    models: provider.models
      .map(catalogEntryFromModel)
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export function resolveTemplateModel(
  templateKey: string,
  modelId: string,
): CatalogEntry | null {
  const model = findBuiltinCatalogModel(templateKey, modelId);
  return model == null ? null : catalogEntryFromModel(model);
}

export function isTemplateAuthAllowed(
  templateKey: string,
  method: ModelAuthMethod,
): boolean {
  const provider = getBuiltinCatalogProvider(templateKey);
  if (provider == null) return false;
  return authMethodsFor(provider).includes(method);
}

export function isThinkingEffortSupported(
  model: CatalogModel,
  effort: ThinkingEffort,
): boolean {
  return thinkingFromCatalogModel(model).levels.some(
    (level) => level.effort === effort,
  );
}
