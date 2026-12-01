// Generates the two index surfaces that nothing else can keep honest:
//
//   1. the ADR index in `docs/reference/adr/README.md` — the list of decisions;
//   2. the module README index in `docs/README.md` — the list of bounded contexts.
//
// Both are enumerations of files that exist. Hand-maintained, they drift in
// exactly one direction: something is added and the list is not updated. The
// generated block makes the list a function of the tree, so "did anyone update
// the index" stops being a question.
//
// Each block is bounded by `gen:<name>:start` / `:end`; everything outside stays
// handwritten.
//
// Usage:
//   node scripts/docs/indexes.ts            # rewrite both blocks
//   node scripts/docs/indexes.ts --check    # fail if either block is stale

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const monolithRoot = join(here, '..', '..');
const repoRoot = join(monolithRoot, '..', '..');
const docsDir = join(repoRoot, 'docs');
const adrDir = join(docsDir, 'reference', 'adr');
const modulesDir = join(monolithRoot, 'src', 'modules');

const checkOnly = process.argv.includes('--check');

interface Block {
  path: string;
  name: string;
  content: string;
}

function markers(name: string): { start: string; end: string } {
  return {
    start: `<!-- gen:${name}:start -->`,
    end: `<!-- gen:${name}:end -->`,
  };
}

/** `# ADR-0001: Title` → `Title`; `- **Status**: x` → `x`. */
function adrMeta(file: string): {
  number: string;
  title: string;
  status: string;
  date: string;
} {
  const text = readFileSync(file, 'utf-8');
  const number =
    /^(\d{4})-/.exec(file.split(/[\\/]/).pop() ?? '')?.[1] ?? '????';
  const title = /^#\s+(?:ADR-\d+:\s*)?(.+)$/m.exec(text)?.[1]?.trim() ?? number;
  const status =
    /^-\s+\*\*Status\*\*:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? 'unknown';
  const date = /^-\s+\*\*Date\*\*:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? '—';
  return { number, title, status, date };
}

function adrIndexBlock(): Block {
  const files = readdirSync(adrDir)
    .filter((f) => /^\d{4}-.+\.md$/.test(f))
    .sort();
  const rows = files.map((f) => {
    const meta = adrMeta(join(adrDir, f));
    // Status strings can be long ("superseded by 0023 (2026-10-02: …)"); the
    // index keeps them whole so a reader never has to open the file to learn
    // that a decision is frozen.
    return `| [${meta.number}](${f}) | ${meta.title} | ${meta.status} | ${meta.date} |`;
  });

  const { start, end } = markers('adr-index');
  return {
    path: join(adrDir, 'README.md'),
    name: 'adr-index',
    content: [
      start,
      '',
      '| ADR | 标题 | 状态 | 日期 |',
      '| --- | --- | --- | --- |',
      ...rows,
      '',
      end,
    ].join('\n'),
  };
}

function moduleIndexBlock(): Block {
  const modules = readdirSync(modulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => {
      try {
        readFileSync(join(modulesDir, name, 'README.md'));
        return true;
      } catch {
        return false;
      }
    })
    .sort();

  const links = modules.map((name) => {
    const href = relative(docsDir, join(modulesDir, name, 'README.md'))
      .split(/[\\/]/)
      .join('/');
    return `[${name}](${href})`;
  });

  const { start, end } = markers('module-index');
  return {
    path: join(docsDir, 'README.md'),
    name: 'module-index',
    content: [start, '', links.join(' · '), '', end].join('\n'),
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

const problems: string[] = [];
const rewritten: string[] = [];

for (const block of [adrIndexBlock(), moduleIndexBlock()]) {
  const { start, end } = markers(block.name);
  const doc = readFileSync(block.path, 'utf-8');
  const startIndex = doc.indexOf(start);
  const endIndex = doc.indexOf(end);
  const rel = relative(repoRoot, block.path).split(/[\\/]/).join('/');

  if (startIndex === -1 || endIndex === -1) {
    problems.push(`${rel}: missing ${start} / ${end} markers`);
    continue;
  }

  if (checkOnly) {
    const current = normalise(doc.slice(startIndex, endIndex + end.length));
    if (current !== normalise(block.content)) {
      problems.push(
        `${rel}: generated ${block.name} is stale — run \`pnpm docs:indexes\``,
      );
    }
    continue;
  }

  const next =
    doc.slice(0, startIndex) + block.content + doc.slice(endIndex + end.length);
  if (next !== doc) {
    writeFileSync(block.path, next, 'utf-8');
    rewritten.push(rel);
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`indexes: ${problem}`);
  process.exit(1);
}

console.log(
  checkOnly
    ? 'indexes: generated ADR and module indexes are current.'
    : `indexes: ${rewritten.length === 0 ? 'already current' : `rewrote ${rewritten.join(', ')}`}.`,
);
