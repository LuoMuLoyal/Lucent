/**
 * Runs the e2e suite with Bun's test runner.
 *
 * Bun's default test discovery only picks up `*.spec.ts` / `*.test.ts`;
 * the repo's e2e files use the `*.e2e-spec.ts` suffix, so the file list is
 * collected here and passed explicitly. An optional path prefix filters the
 * suite (`test/contract`, `test/security`, ...).
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

function collectE2eFiles(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectE2eFiles(fullPath, out);
    } else if (entry.name.endsWith('.e2e-spec.ts')) {
      out.push(fullPath);
    }
  }
}

const root = process.cwd();
const filter = (process.argv[2] ?? '').replace(/^\.?\//, '');
const all: string[] = [];
collectE2eFiles(join(root, 'test'), all);

const files = all
  .map((file) => relative(root, file).split(sep).join('/'))
  .filter((file) => filter === '' || file.startsWith(filter))
  .sort()
  .map((file) => `./${file}`);

if (files.length === 0) {
  console.error(
    `No e2e test files matched${filter === '' ? '' : ` "${filter}"`}`,
  );
  process.exit(1);
}

console.log(`Running ${String(files.length)} e2e files with bun test`);
const result = spawnSync(
  process.execPath,
  ['test', '--timeout=90000', ...files],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'test' },
  },
);

if (result.error !== undefined) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
