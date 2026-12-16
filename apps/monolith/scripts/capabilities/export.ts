/**
 * Writes `docs/reference/generated/capabilities.json` from CAPABILITY_CATALOG.
 * Regenerated artifact — do not hand-edit.
 *
 * Usage (from apps/monolith or via pnpm --filter monolith):
 *   node scripts/capabilities/export.ts
 *   node scripts/capabilities/export.ts --check   # exit 1 if drift
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const monolithRoot = path.resolve(thisDir, '../..');
const repoRoot = path.resolve(monolithRoot, '../..');
const outputPath = path.join(
  repoRoot,
  'docs/reference/generated/capabilities.json',
);

interface CatalogModule {
  buildCapabilityCatalogDocument: () => {
    version: 1;
    slots: unknown[];
    exemptComposeProfiles: string[];
    modelProtocols?: string[];
  };
}

interface ModelValuesModule {
  MODEL_PROTOCOLS: readonly string[];
}

async function loadCatalog(): Promise<CatalogModule> {
  const jiti = createJiti(import.meta.url);
  return jiti.import<CatalogModule>(
    path.join(monolithRoot, 'src/config/capabilities/catalog.ts'),
  );
}

async function loadModelProtocols(): Promise<readonly string[]> {
  const jiti = createJiti(import.meta.url);
  const mod = await jiti.import<ModelValuesModule>(
    path.join(monolithRoot, 'src/modules/models/domain/shared/model-values.ts'),
  );
  return mod.MODEL_PROTOCOLS;
}

function formatDocument(doc: unknown): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  const catalog = await loadCatalog();
  const modelProtocols = await loadModelProtocols();
  const document = {
    ...catalog.buildCapabilityCatalogDocument(),
    modelProtocols: [...modelProtocols],
  };
  const next = formatDocument(document);

  if (checkOnly) {
    let current = '';
    try {
      current = readFileSync(outputPath, 'utf8');
    } catch {
      console.error(
        `capabilities.json missing at ${outputPath} — run pnpm export:capabilities`,
      );
      process.exit(1);
    }
    if (current !== next) {
      console.error(
        'capabilities.json differs from CAPABILITY_CATALOG — run pnpm export:capabilities and commit.',
      );
      process.exit(1);
    }
    console.log('capabilities.json is up to date.');
    return;
  }

  mkdirSync(path.dirname(outputPath), { recursive: true });
  const tmpPath = `${outputPath}.tmp`;
  writeFileSync(tmpPath, next, 'utf8');
  renameSync(tmpPath, outputPath);
  console.log(
    `Wrote ${path.relative(repoRoot, outputPath)} (${document.slots.length} slots)`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
