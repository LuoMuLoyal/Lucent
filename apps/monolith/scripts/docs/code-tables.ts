// Generates the two reference tables that describe code constants:
//
//   1. the retention table in `docs/reference/retention.md`, from
//      `src/modules/retention/retention-policy.ts`;
//   2. the status→code fallback table in
//      `docs/explanation/contract-generation-and-errors.md`, from
//      `src/common/api/status-fallback.ts`.
//
// Both were hand-copied from code and both drift in the same way: the constant
// changes, the prose does not. Rendering them from the module that owns the rule
// removes the copy; the surrounding prose still explains why the rule exists.
//
// Usage:
//   node scripts/docs/code-tables.ts            # rewrite both blocks
//   node scripts/docs/code-tables.ts --check    # fail if either block is stale

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

const here = dirname(fileURLToPath(import.meta.url));
const monolithRoot = join(here, '..', '..');
const repoRoot = join(monolithRoot, '..', '..');
const docsDir = join(repoRoot, 'docs');

const checkOnly = process.argv.includes('--check');

interface RetentionEntry {
  table: string;
  days: number | null;
  predicate: string;
  action: string;
}

function markers(name: string): { start: string; end: string } {
  return {
    start: `<!-- gen:${name}:start -->`,
    end: `<!-- gen:${name}:end -->`,
  };
}

function normalise(text: string): string {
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

async function retentionBlock(): Promise<string> {
  const jiti = createJiti(import.meta.url);
  const mod = (await jiti.import(
    join(monolithRoot, 'src', 'modules', 'retention', 'retention-policy.ts'),
  )) as {
    RETENTION_POLICY: readonly RetentionEntry[];
    DATA_RETENTION_CRON: string;
  };

  const { start, end } = markers('retention-table');
  const rows = mod.RETENTION_POLICY.map((entry) => {
    const period =
      entry.days === null ? '过期即删' : `${String(entry.days)} 天`;
    return `| ${entry.table} | ${period} | ${entry.predicate} | ${entry.action} |`;
  });

  return [
    start,
    '',
    `清理调度：\`DATA_RETENTION_CRON = '${mod.DATA_RETENTION_CRON}'\`（UTC）。`,
    '',
    '| 数据 | 保留期 | 判定依据 | 执行 |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    end,
  ].join('\n');
}

async function fallbackBlock(): Promise<string> {
  const jiti = createJiti(import.meta.url);
  const mod = (await jiti.import(
    join(monolithRoot, 'src', 'common', 'api', 'status-fallback.ts'),
  )) as {
    PROBLEM_CODE_BY_STATUS: Record<string, string>;
    PROBLEM_CODE_UNMAPPED: Record<string, string>;
  };

  const { start, end } = markers('status-fallback-table');
  const rows = Object.entries(mod.PROBLEM_CODE_BY_STATUS)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([status, code]) => `| ${status} | \`${code}\` |`);

  return [
    start,
    '',
    '| HTTP 状态 | 回落业务码 |',
    '| --- | --- |',
    ...rows,
    `| 其余（HTTP 路径） | \`${mod.PROBLEM_CODE_UNMAPPED.http}\` |`,
    `| 其余 5xx（SSE 事件） | \`${mod.PROBLEM_CODE_UNMAPPED.sseServerError}\` |`,
    `| 其余 4xx（SSE 事件） | \`${mod.PROBLEM_CODE_UNMAPPED.sseClientError}\` |`,
    '',
    end,
  ].join('\n');
}

interface Target {
  path: string;
  name: string;
  content: string;
}

const targets: Target[] = [
  {
    path: join(docsDir, 'reference', 'retention.md'),
    name: 'retention-table',
    content: await retentionBlock(),
  },
  {
    path: join(docsDir, 'explanation', 'contract-generation-and-errors.md'),
    name: 'status-fallback-table',
    content: await fallbackBlock(),
  },
];

const problems: string[] = [];
const rewritten: string[] = [];

for (const target of targets) {
  const { start, end } = markers(target.name);
  const doc = readFileSync(target.path, 'utf-8');
  const startIndex = doc.indexOf(start);
  const endIndex = doc.indexOf(end);
  const rel = target.path
    .replace(`${repoRoot}/`, '')
    .replace(`${repoRoot}\\`, '');

  if (startIndex === -1 || endIndex === -1) {
    problems.push(`${rel}: missing ${start} / ${end} markers`);
    continue;
  }

  if (checkOnly) {
    const current = normalise(doc.slice(startIndex, endIndex + end.length));
    if (current !== normalise(target.content)) {
      problems.push(
        `${rel}: generated ${target.name} is stale — run \`pnpm docs:tables\``,
      );
    }
    continue;
  }

  const next =
    doc.slice(0, startIndex) +
    target.content +
    doc.slice(endIndex + end.length);
  if (next !== doc) {
    writeFileSync(target.path, next, 'utf-8');
    rewritten.push(rel);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`code-tables: ${problem}`);
  process.exit(1);
}

console.log(
  checkOnly
    ? 'code-tables: retention and status-fallback tables are current.'
    : `code-tables: ${rewritten.length === 0 ? 'already current' : `rewrote ${rewritten.join(', ')}`}.`,
);
