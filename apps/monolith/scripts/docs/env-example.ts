// Structural check for the deployment env templates.
//
// `.env.production.example`, `.env.development.example` and
// `.env.test.example` are what an operator copies to `.env`; nothing else
// fails when one of them forgets a variable that the schema validates, so a
// new key silently ships undocumented. This check closes that gap the same way
// `runtime-config-example.ts` does for the runtime-config document.
//
// Two deliberate design choices:
//   - The expected set is the `environment.validation.ts` schema, not the
//     `EnvKey` enum. The enum is wider: it also carries the runtime-config
//     document's metadata keys, which are never written to `.env`.
//   - A key counts as documented when it appears either as `KEY=...` or as a
//     commented reference (`# KEY=...`). Some templates intentionally leave a
//     variable unset and say so in a comment (`.env.test.example` does this for
//     `REDIS_URL` and `RABBITMQ_URL`), and a commented note is documentation.
//
// Extras are not reported: the templates also declare compose-only inputs
// (`POSTGRES_PASSWORD`, `LUCENT_IMAGE`, …) that the app never reads.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

/** Templates an operator can copy wholesale to `.env`. */
export const ENV_TEMPLATE_PATHS = [
  '.env.production.example',
  '.env.development.example',
  '.env.test.example',
] as const;

const ENV_KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/u;

interface EnvironmentSchemaLike {
  validatedEnvSchema: { shape: Record<string, unknown> };
}

/**
 * Extracts every key a template mentions.
 *
 * `KEY=value` counts, and so does a commented `# KEY=value`: leaving a
 * variable deliberately unset is still documenting it.
 */
export function extractTemplateKeys(raw: string): Set<string> {
  const seen = new Set<string>();
  for (const rawLine of raw.split(/\r?\n/u)) {
    const line = rawLine.trim().replace(/^#+\s*/u, '');
    const separator = line.indexOf('=');
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    if (ENV_KEY_PATTERN.test(key)) {
      seen.add(key);
    }
  }
  return seen;
}

/** Human-readable problems for one template; empty means it covers the schema. */
export function diffTemplateKeys(
  path: string,
  raw: string,
  expectedKeys: readonly string[],
): string[] {
  const seen = extractTemplateKeys(raw);
  const missing = [...expectedKeys].filter((key) => !seen.has(key)).sort();
  if (missing.length === 0) return [];
  return [`${path}: missing environment variables: ${missing.join(', ')}`];
}

/**
 * Checks every template against the schema.
 *
 * The schema is loaded through jiti because the docs scripts run on plain Node
 * while the schema lives in TypeScript with `.js` import specifiers.
 */
export async function collectEnvTemplateProblems(
  repoRoot: string,
): Promise<string[]> {
  const jiti = createJiti(import.meta.url);
  // Resolved from this module, not from `repoRoot`: the schema belongs to the
  // same package as this script, while the templates live at the repo root.
  const schema = await jiti.import<EnvironmentSchemaLike>(
    fileURLToPath(
      new URL(
        '../../src/config/env/environment.validation.ts',
        import.meta.url,
      ),
    ),
  );
  const expectedKeys = Object.keys(schema.validatedEnvSchema.shape);

  const problems: string[] = [];
  for (const path of ENV_TEMPLATE_PATHS) {
    const absolute = join(repoRoot, path);
    if (!existsSync(absolute)) {
      problems.push(`${path}: file is missing`);
      continue;
    }
    problems.push(
      ...diffTemplateKeys(path, readFileSync(absolute, 'utf8'), expectedKeys),
    );
  }
  return problems;
}
