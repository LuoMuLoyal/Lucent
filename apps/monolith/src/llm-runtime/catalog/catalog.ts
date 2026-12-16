import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface CatalogModel {
  readonly id: string;
  readonly name: string;
  readonly api: string;
  readonly reasoning: boolean;
  readonly input: readonly string[];
  readonly contextWindow: number;
  readonly maxTokens: number;
  readonly thinkingLevelMap?: Readonly<Record<string, string | null>>;
  readonly compat?: Readonly<Record<string, unknown>>;
  readonly headers?: Readonly<Record<string, string | null>>;
  readonly inputLimits?: Readonly<Record<string, unknown>>;
  readonly promptCache?: Readonly<Record<string, unknown>>;
  readonly cost?: Readonly<Record<string, unknown>>;
}

export interface CatalogOAuthInfo {
  readonly name: string;
  readonly isSubscription: boolean;
  readonly loginLabel?: string;
  readonly signedInLabel?: string;
}

export interface CatalogProvider {
  readonly key: string;
  readonly name: string;
  readonly baseUrl: string | null;
  readonly apiKey: boolean;
  readonly oauth: CatalogOAuthInfo | null;
  readonly models: readonly CatalogModel[];
}

export interface BuiltinModelCatalog {
  readonly source: {
    readonly package: string;
    readonly version: string;
    readonly dataGeneratedAt: string | null;
  };
  readonly digest: string;
  readonly providers: readonly CatalogProvider[];
}

let cachedCatalog: BuiltinModelCatalog | null = null;

/** Reads the build-time generated catalog once; never touches the network. */
export function getBuiltinCatalog(): BuiltinModelCatalog {
  if (cachedCatalog != null) return cachedCatalog;
  const here = dirname(fileURLToPath(import.meta.url));
  const raw = readFileSync(join(here, 'generated/model-catalog.json'), 'utf8');
  cachedCatalog = JSON.parse(raw) as BuiltinModelCatalog;
  return cachedCatalog;
}

export function getBuiltinCatalogProvider(key: string): CatalogProvider | null {
  return (
    getBuiltinCatalog().providers.find((provider) => provider.key === key) ??
    null
  );
}

export function findBuiltinCatalogModel(
  providerKey: string,
  modelId: string,
): CatalogModel | null {
  const provider = getBuiltinCatalogProvider(providerKey);
  if (provider == null) return null;
  return provider.models.find((model) => model.id === modelId) ?? null;
}
