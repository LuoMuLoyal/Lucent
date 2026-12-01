// Generates the environment-variable reference table from the zod schema.
//
// The table is derived, never written: `environment-variables.md` documents why a
// key exists, and the key/required/default/description matrix is what drifts when
// someone adds a variable and forgets the doc. The generated block lives between
// `gen:env-reference:start` / `:end` and everything outside it stays handwritten.
//
// Descriptions come from `.describe()` on each schema entry, so one edit in
// `environment.validation.ts` updates both runtime validation docs and the table.
//
// Usage:
//   node scripts/docs/env-reference.ts            # rewrite the generated block
//   node scripts/docs/env-reference.ts --check    # fail if the block is stale
//   node scripts/docs/env-reference.ts --print    # print the table only

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const START = '<!-- gen:env-reference:start -->';
const END = '<!-- gen:env-reference:end -->';

const here = dirname(fileURLToPath(import.meta.url));
const monolithRoot = join(here, '..', '..');
const repoRoot = join(monolithRoot, '..', '..');
const docPath = join(repoRoot, 'docs', 'reference', 'environment-variables.md');

interface ZodLike {
  type?: string;
  description?: string;
  def?: {
    type?: string;
    description?: string;
    defaultValue?: unknown;
    innerType?: ZodLike;
  };
}

/** Unwrap `ZodDefault` / `ZodOptional` / `ZodEffects` to the underlying schema. */
function unwrap(schema: ZodLike): { kind: string; core: ZodLike } {
  let current = schema;
  let optional = false;
  let hasDefault = false;
  let defaultValue: unknown;

  for (;;) {
    const type = current.type ?? current.def?.type;
    if (type === 'default') {
      hasDefault = true;
      defaultValue = current.def?.defaultValue;
      current = current.def?.innerType as ZodLike;
      continue;
    }
    if (type === 'optional' || type === 'nullable') {
      optional = true;
      current = current.def?.innerType as ZodLike;
      continue;
    }
    return {
      kind: hasDefault ? 'default' : optional ? 'optional' : 'required',
      core: current,
    };
  }
}

function formatDefault(value: unknown): string {
  if (typeof value === 'function') {
    // Zod 4 stores defaults as a thunk; call it, but never let a throwing
    // default break doc generation.
    try {
      return formatDefault((value as () => unknown)());
    } catch {
      return '—';
    }
  }
  if (value === undefined) return '—';
  if (value === null) return '`null`';
  if (typeof value === 'string') return value === '' ? '空串' : `\`${value}\``;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return `\`${String(value)}\``;
  }
  if (Array.isArray(value)) return `\`${JSON.stringify(value)}\``;
  return '—';
}

async function main(): Promise<void> {
  const jiti = createJiti(import.meta.url);
  const mod = (await jiti.import(
    join(monolithRoot, 'src', 'config', 'env', 'environment.validation.ts'),
  )) as {
    validatedEnvSchema?: { shape?: Record<string, ZodLike> };
    envSchema?: { shape?: Record<string, ZodLike> };
  };

  const shape = mod.envSchema?.shape ?? mod.validatedEnvSchema?.shape;
  if (!shape) {
    console.error(
      'env-reference: cannot read envSchema shape from the module.',
    );
    process.exit(1);
  }

  const rows = Object.entries(shape).map(([key, schema]) => {
    const { kind, core } = unwrap(schema);
    const description =
      schema.description ??
      schema.def?.description ??
      core.description ??
      core.def?.description ??
      '';
    const defaultValue =
      (schema.def as { defaultValue?: unknown })?.defaultValue ??
      (core.def as { defaultValue?: unknown })?.defaultValue;
    return {
      key,
      required: kind === 'required',
      default: kind === 'default' ? formatDefault(defaultValue) : '—',
      description: description.trim(),
      missingDescription: description.trim() === '',
    };
  });

  rows.sort((a, b) => a.key.localeCompare(b.key));

  const withoutDescription = rows.filter((r) => r.missingDescription);
  const table = [
    START,
    '',
    '| 变量 | 必填 | 默认值 | 说明 |',
    '| --- | --- | --- | --- |',
    ...rows.map(
      (r) =>
        `| \`${r.key}\` | ${r.required ? '是' : '否'} | ${r.default} | ${r.description || '—'} |`,
    ),
    '',
    END,
  ].join('\n');

  if (process.argv.includes('--print')) {
    console.log(table);
    return;
  }

  const doc = readFileSync(docPath, 'utf-8');
  const startIndex = doc.indexOf(START);
  const endIndex = doc.indexOf(END);
  if (startIndex === -1 || endIndex === -1) {
    console.error(
      `env-reference: generated block markers not found in ${docPath}.`,
    );
    process.exit(1);
  }

  const next =
    doc.slice(0, startIndex) + table + doc.slice(endIndex + END.length);

  if (process.argv.includes('--check')) {
    // Compare normalised lines: prettier pads markdown table pipes, and the
    // check must not fail on formatting it will itself rewrite.
    const current = normaliseBlock(
      doc.slice(startIndex, endIndex + END.length),
    );
    const expected = normaliseBlock(table);
    if (current !== expected) {
      console.error(
        'env-reference: the generated table is stale — run `pnpm docs:env`.',
      );
      process.exit(1);
    }
    console.log(`env-reference: table is current (${rows.length} keys).`);
    return;
  }

  writeFileSync(docPath, next, 'utf-8');
  console.log(`env-reference: wrote ${rows.length} keys into the doc.`);

  if (withoutDescription.length > 0) {
    console.error(
      `env-reference: ${withoutDescription.length} key(s) have no .describe() — add one in environment.validation.ts:`,
    );
    for (const row of withoutDescription) console.error(`  - ${row.key}`);
    process.exit(1);
  }
}

await main();

/** Collapse table padding so formatting differences do not fail the check. */
function normaliseBlock(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line.trimStart().startsWith('|')
        ? line
            .replace(/\s*\|\s*/g, '|')
            .replace(/-{3,}/g, '---')
            .trim()
        : line.trim(),
    )
    .filter((line) => line !== '')
    .join('\n');
}
