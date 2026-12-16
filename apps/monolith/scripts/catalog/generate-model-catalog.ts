/**
 * Builds the versioned built-in chat model catalog from the locked
 * `@earendil-works/pi-ai` package.
 *
 * The runtime never reads the upstream package or a host harness installation:
 * it reads only the checked-in JSON produced here. Re-run this script after
 * bumping the dependency; `catalog.spec.ts` verifies the recorded source
 * version and digest still match the generated asset.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  builtinProviders,
  getBuiltinModelDataGeneratedAt,
} from '@earendil-works/pi-ai/providers/all';

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(thisDir, '../..');
const outputPath = path.join(
  repoRoot,
  'src/llm-runtime/catalog/generated/model-catalog.json',
);

interface CatalogModel {
  readonly id: string;
  readonly name: string;
  readonly api: string;
  readonly reasoning: boolean;
  readonly input: readonly string[];
  readonly contextWindow: number;
  readonly maxTokens: number;
  readonly thinkingLevelMap?: Record<string, string | null>;
  readonly compat?: Record<string, unknown>;
  readonly headers?: Record<string, string | null>;
  readonly inputLimits?: Record<string, unknown>;
  readonly promptCache?: Record<string, unknown>;
  readonly cost?: Record<string, unknown>;
}

interface CatalogProvider {
  readonly key: string;
  readonly name: string;
  readonly baseUrl: string | null;
  readonly apiKey: boolean;
  readonly oauth: {
    readonly name: string;
    readonly isSubscription: boolean;
    readonly loginLabel?: string;
    readonly signedInLabel?: string;
  } | null;
  readonly models: readonly CatalogModel[];
}

function readPackageVersion(): string {
  const raw = fs.readFileSync(
    path.join(repoRoot, 'node_modules/@earendil-works/pi-ai/package.json'),
    'utf8',
  );
  const parsed = JSON.parse(raw) as { version?: string };
  return parsed.version ?? 'unknown';
}

function compactModel(model: Record<string, unknown>): CatalogModel {
  const out: Record<string, unknown> = {
    id: model['id'],
    name: model['name'],
    api: model['api'],
    reasoning: model['reasoning'] === true,
    input: Array.isArray(model['input']) ? model['input'] : ['text'],
    contextWindow: model['contextWindow'],
    maxTokens: model['maxTokens'],
  };
  for (const key of [
    'thinkingLevelMap',
    'compat',
    'headers',
    'inputLimits',
    'promptCache',
    'cost',
  ] as const) {
    if (model[key] !== undefined) out[key] = model[key];
  }
  return out as unknown as CatalogModel;
}

function buildCatalog(): {
  source: { package: string; version: string; dataGeneratedAt: string | null };
  digest: string;
  providers: CatalogProvider[];
} {
  const providers: CatalogProvider[] = [];
  for (const provider of builtinProviders()) {
    const models = provider.getModels();
    if (models.length === 0) continue;
    const oauth = provider.auth.oauth;
    providers.push({
      key: provider.id,
      name: provider.name,
      baseUrl: provider.baseUrl ?? null,
      apiKey: provider.auth.apiKey != null,
      oauth:
        oauth == null
          ? null
          : {
              name: oauth.name,
              isSubscription: oauth.isSubscription === true,
              ...(oauth.loginLabel != null
                ? { loginLabel: oauth.loginLabel }
                : {}),
              ...(oauth.signedInLabel != null
                ? { signedInLabel: oauth.signedInLabel }
                : {}),
            },
      models: models
        .map((model) =>
          compactModel(model as unknown as Record<string, unknown>),
        )
        .sort((a, b) => a.id.localeCompare(b.id)),
    });
  }
  providers.sort((a, b) => a.key.localeCompare(b.key));
  const dataGeneratedAtRaw = getBuiltinModelDataGeneratedAt();
  const body = {
    source: {
      package: '@earendil-works/pi-ai',
      version: readPackageVersion(),
      dataGeneratedAt:
        dataGeneratedAtRaw == null
          ? null
          : new Date(dataGeneratedAtRaw).toISOString(),
    },
    providers,
  };
  const digest = createHash('sha256')
    .update(JSON.stringify(body))
    .digest('hex');
  return { ...body, digest };
}

const catalog = buildCatalog();
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
const modelCount = catalog.providers.reduce(
  (sum, provider) => sum + provider.models.length,
  0,
);
console.log(
  `Wrote ${catalog.providers.length} providers / ${modelCount} models to ${path.relative(repoRoot, outputPath)} (digest ${catalog.digest.slice(0, 12)})`,
);
