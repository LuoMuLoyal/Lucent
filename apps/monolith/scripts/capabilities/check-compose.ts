/**
 * Ensures every Compose profile under compose/main + compose/graph is either
 * referenced by CAPABILITY_CATALOG or listed in CAPABILITY_EXEMPT_COMPOSE_PROFILES,
 * and that catalog profile names exist in those compose files.
 *
 * Usage: node scripts/capabilities/check-compose.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const monolithRoot = path.resolve(thisDir, '../..');
const repoRoot = path.resolve(monolithRoot, '../..');

const COMPOSE_DIRS = [
  path.join(repoRoot, 'compose/main'),
  path.join(repoRoot, 'compose/graph'),
] as const;

interface CatalogModule {
  CAPABILITY_EXEMPT_COMPOSE_PROFILES: readonly string[];
  collectCatalogComposeProfiles: () => string[];
}

async function loadCatalog(): Promise<CatalogModule> {
  const jiti = createJiti(import.meta.url);
  return jiti.import<CatalogModule>(
    path.join(monolithRoot, 'src/config/capabilities/catalog.ts'),
  );
}

function listYamlFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.yml'))
    .map((name) => path.join(dir, name));
}

/** Collect profile names from compose YAML (profiles: ['x'] and list form). */
export function extractComposeProfiles(raw: string): Set<string> {
  const names = new Set<string>();
  const inline = [...raw.matchAll(/profiles:\s*\[([^\]]*)\]/gu)];
  for (const match of inline) {
    const body = match[1] ?? '';
    for (const part of body.split(',')) {
      const name = part.trim().replaceAll(/['"]/gu, '');
      if (name.length > 0) {
        names.add(name);
      }
    }
  }

  // Block form:
  // profiles:
  //   - neo4j
  //   - semantica
  const block = [
    ...raw.matchAll(/profiles:\s*\n((?:\s+-\s+['"]?[a-z0-9-]+['"]?\s*\n)+)/gu),
  ];
  for (const match of block) {
    const body = match[1] ?? '';
    for (const line of body.split('\n')) {
      const m = /^\s*-\s*['"]?([a-z0-9-]+)['"]?\s*$/u.exec(line);
      if (m?.[1]) {
        names.add(m[1]);
      }
    }
  }

  return names;
}

async function main(): Promise<void> {
  const catalog = await loadCatalog();
  const catalogProfiles = new Set(catalog.collectCatalogComposeProfiles());
  const exempt = new Set(catalog.CAPABILITY_EXEMPT_COMPOSE_PROFILES);

  const composeProfiles = new Set<string>();
  for (const dir of COMPOSE_DIRS) {
    for (const file of listYamlFiles(dir)) {
      const raw = readFileSync(file, 'utf8');
      for (const name of extractComposeProfiles(raw)) {
        composeProfiles.add(name);
      }
    }
  }

  const problems: string[] = [];

  for (const name of [...composeProfiles].sort()) {
    if (!catalogProfiles.has(name) && !exempt.has(name)) {
      problems.push(
        `compose profile "${name}" is neither in CAPABILITY_CATALOG nor CAPABILITY_EXEMPT_COMPOSE_PROFILES`,
      );
    }
  }

  for (const name of [...catalogProfiles].sort()) {
    if (!composeProfiles.has(name)) {
      problems.push(
        `catalog references compose profile "${name}" but it is missing under compose/main or compose/graph`,
      );
    }
  }

  for (const name of [...exempt].sort()) {
    if (catalogProfiles.has(name)) {
      problems.push(
        `exempt profile "${name}" is also activated by the catalog — remove from exempt or catalog`,
      );
    }
  }

  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(problem);
    }
    process.exit(1);
  }

  console.log(
    `compose profiles OK (${composeProfiles.size} found, ${catalogProfiles.size} catalog, ${exempt.size} exempt)`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
