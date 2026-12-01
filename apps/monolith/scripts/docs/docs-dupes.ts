// `pnpm docs:dupes` — report prose that two documents both carry.
//
// Report-only on purpose. The files that legitimately repeat themselves
// (migration logs, archive snapshots, generated references) are excluded, and a
// shared table row is not the same defect as a repeated paragraph. What it
// catches is the real one: the same conclusion written out twice, which is how
// "one doc, one job" dies.
//
// Usage: node scripts/docs/docs-dupes.ts [--min-lines=3] [--top=20]

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, relative } from 'node:path';

interface Occurrence {
  file: string;
  startLine: number;
}

const EXCLUDED_DIR_NAMES = [
  'archive',
  'logs',
  'generated',
  'node_modules',
  'dist',
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIR_NAMES.includes(entry.name)) continue;
      walk(full, out);
    } else if (entry.name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

/** Normalise a prose line enough to compare intent, not formatting. */
function normalise(line: string): string {
  return line
    .replace(/^[#>\s*-]+/, '')
    .replace(/[`*_|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function argNumber(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.split('=')[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function main(): void {
  const minLines = argNumber('min-lines', 3);
  const top = argNumber('top', 20);
  // `pnpm --filter monolith` runs this with the app dir as cwd; the docs tree
  // and the other apps live at the repo root.
  const root = execSync('git rev-parse --show-toplevel', {
    encoding: 'utf-8',
  }).trim();

  const files = [
    ...walk(join(root, 'docs')),
    ...walk(join(root, 'apps')),
  ].filter((f) => exists(f));

  const index = new Map<string, Occurrence[]>();

  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, '/');
    const lines = readFileSync(file, 'utf-8').split(/\r?\n/);
    // Blank the front-matter block: `status: active` in 25 ADRs is metadata
    // agreement, not duplicated prose.
    const norm = blankFrontMatter(lines).map(normalise);
    for (let i = 0; i + minLines <= norm.length; i++) {
      const window = norm.slice(i, i + minLines);
      // Skip windows containing structural noise or very short lines: a run of
      // `| --- |` table separators or `- Status: accepted` is not duplicated
      // prose. At least one line must read like a sentence.
      if (window.some((l) => l.length < 12)) continue;
      if (Math.max(...window.map((l) => l.length)) < 40) continue;
      const key = window.join('\n');
      const list = index.get(key) ?? [];
      list.push({ file: rel, startLine: i + 1 });
      index.set(key, list);
    }
  }

  const dupes = [...index.entries()]
    .filter(([, occurrences]) => {
      const files = new Set(occurrences.map((o) => o.file));
      return files.size > 1;
    })
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, top);

  if (dupes.length === 0) {
    console.log(
      `docs-dupes: no prose repeated across files (min ${minLines} consecutive lines).`,
    );
    return;
  }

  console.log(
    `docs-dupes: ${dupes.length} repeated passage(s) across files (min ${minLines} lines). Report only — ` +
      'link to the owning doc instead of restating it.',
  );
  for (const [key, occurrences] of dupes) {
    const first = occurrences[0];
    console.log(
      `\n- ${occurrences.length}x, first at ${first.file}:${first.startLine}`,
    );
    console.log(`  ${key.split('\n')[0].slice(0, 120)}`);
    for (const o of occurrences.slice(1)) {
      console.log(`  also: ${o.file}:${o.startLine}`);
    }
  }
}

function exists(path: string): boolean {
  try {
    return statSync(path).isDirectory() ? false : true;
  } catch {
    return false;
  }
}

/** Replace the leading `---` … `---` block with empty lines (keeps offsets). */
function blankFrontMatter(lines: string[]): string[] {
  if (lines[0]?.trim() !== '---') return lines;
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  if (end === -1) return lines;
  return lines.map((line, i) => (i <= end ? '' : line));
}

main();
