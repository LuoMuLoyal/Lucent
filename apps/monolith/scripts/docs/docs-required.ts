// `pnpm docs:required` — fail when behaviour-carrying code changed without a
// docs change in the same work.
//
// The rule is intentionally coarse: it does not try to decide whether a given
// line is user-visible. It asks one question — did this change touch code under
// a watched prefix, and did it also touch `docs/**` or a module README? — and
// gives two explicit escape hatches for the cases where the answer is "it
// shouldn't have to".
//
// Usage:
//   node scripts/docs/docs-required.ts                 # vs origin/main, then HEAD
//   node scripts/docs/docs-required.ts --base=main
//   DOCS_EXEMPT=1 node scripts/docs/docs-required.ts   # bypass (CI metadata, deps)

import { execSync } from 'node:child_process';

import {
  describeDocsRequired,
  DOCS_EXEMPT_MARKER,
  evaluateDocsRequired,
} from './governance.ts';

function run(cmd: string): string {
  try {
    return execSync(cmd, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch {
    return '';
  }
}

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit?.slice(prefix.length);
}

/** First ref that resolves, so the check works on a fresh clone too. */
function resolveBase(): string | undefined {
  const explicit = argValue('base');
  const candidates = explicit
    ? [explicit]
    : ['origin/main', 'origin/develop', 'main', 'develop', 'HEAD~1'];
  return candidates.find((ref) => run(`git rev-parse --verify ${ref}`).trim());
}

function main(): void {
  const base = resolveBase();
  if (!base) {
    console.error(
      'docs-required: no base ref found (git history unavailable).',
    );
    process.exit(1);
  }

  const committed = run(`git diff --name-only ${base}...HEAD`)
    .split('\n')
    .filter(Boolean);
  const working = run('git diff --name-only HEAD').split('\n').filter(Boolean);
  const untracked = run('git ls-files --others --exclude-standard')
    .split('\n')
    .filter(Boolean);
  const changedFiles = [...new Set([...committed, ...working, ...untracked])];

  // The exemption marker can be on any changed file, so scan the diff text
  // rather than the tree (an unrelated file carrying it must not count).
  const diffText =
    run(`git diff ${base}...HEAD`) +
    run('git diff HEAD') +
    untracked
      .filter((f) => /\.(md|ts|tsx|js|json|ya?ml|sh)$/.test(f))
      .map((f) => run(`git show :${f}`) || '')
      .join('\n');

  const result = evaluateDocsRequired({
    changedFiles,
    diffText: diffText.includes(DOCS_EXEMPT_MARKER) ? DOCS_EXEMPT_MARKER : '',
    exemptEnv: process.env.DOCS_EXEMPT === '1',
  });

  const message = describeDocsRequired(result);
  if (result.ok) {
    console.log(message);
    return;
  }
  console.error(message);
  process.exit(1);
}

main();
