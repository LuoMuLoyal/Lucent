// Documentation governance checks — pure/testable. Node 26 native TS, ESM.
//
// Three checks that `docs:verify` and the `docs:required` / `docs:dupes` CLIs
// share. They are split out of `coverage.ts` because each one audits a
// different surface (ownership routing, the ADR index, and change→doc linkage)
// rather than the docs tree itself.

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parseFrontMatter, parseInstant } from './coverage.ts';

// --- CODEOWNERS ---------------------------------------------------------
/**
 * A CODEOWNERS rule whose path does not exist is silently dead: GitHub keeps
 * routing those files to the default rule, so the protection looks present and
 * is not. This is the documented failure mode when a repository is moved into a
 * monorepo subdirectory — the copied file keeps the pre-move paths.
 */

export interface CodeOwnersRule {
  pattern: string;
  owners: string;
}

export function parseCodeOwners(content: string): CodeOwnersRule[] {
  const rules: CodeOwnersRule[] = [];
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    rules.push({ pattern: parts[0], owners: parts.slice(1).join(' ') });
  }
  return rules;
}

/** Patterns that cannot be existence-checked (globs, negation, the catch-all). */
function isCheckableCodeOwnersPattern(pattern: string): boolean {
  if (pattern === '*' || pattern.startsWith('!')) return false;
  return !/[*?[\]]/.test(pattern);
}

/** Repo-relative path a CODEOWNERS pattern points at. */
export function codeOwnersPath(pattern: string): string {
  return pattern.replace(/^\//, '').replace(/\/$/, '');
}

export function findCodeOwnersProblems(
  repoRoot: string,
  content: string,
  options: {
    requireDocsOwnership?: boolean;
    /** Injectable so the existence branch is testable without a fake tree. */
    pathExists?: (absolutePath: string) => boolean;
  } = {},
): string[] {
  const pathExists = options.pathExists ?? existsSync;
  const problems: string[] = [];
  const rules = parseCodeOwners(content);
  for (const rule of rules) {
    if (!isCheckableCodeOwnersPattern(rule.pattern)) continue;
    const rel = codeOwnersPath(rule.pattern);
    if (!rel) continue;
    if (!pathExists(resolve(repoRoot, rel))) {
      problems.push(
        `.github/CODEOWNERS: rule "${rule.pattern}" points at a path that does not exist — the rule is silently dead`,
      );
    }
  }
  if (options.requireDocsOwnership) {
    const hasDocsRule = rules.some((rule) => {
      const rel = codeOwnersPath(rule.pattern);
      return rel === 'docs' || rel.startsWith('docs/');
    });
    if (!hasDocsRule) {
      problems.push(
        '.github/CODEOWNERS: no rule covers docs/ — documentation changes route to the default owner only',
      );
    }
  }
  return problems;
}

// --- ADR index ----------------------------------------------------------
/**
 * ADRs are edited documents with sequential numbering, so the index is the only
 * place that can drift silently: a new file nobody listed, or an entry pointing
 * at a deleted file. Both directions are checked.
 */
const ADR_FILE_RE = /^(\d{4})-[a-z0-9-]+\.md$/;
const ADR_INDEX_LINK_RE = /\((\d{4})-[a-z0-9-]+\.md\)/g;

export function findAdrIndexProblems(
  adrFiles: string[],
  indexContent: string | undefined,
): string[] {
  const files = adrFiles
    .map((f) => f.split('/').pop() ?? f)
    .filter((name) => ADR_FILE_RE.test(name));
  const numbers = files
    .map((name) => ADR_FILE_RE.exec(name)?.[1])
    .filter((n): n is string => Boolean(n))
    .sort();

  if (indexContent === undefined) {
    return numbers.length > 0
      ? ['docs/reference/adr/README.md: missing — the ADR index is required']
      : [];
  }

  const indexed = [...indexContent.matchAll(ADR_INDEX_LINK_RE)]
    .map((m) => m[1])
    .sort();

  const problems: string[] = [];
  for (const n of numbers) {
    if (!indexed.includes(n)) {
      problems.push(
        `docs/reference/adr/README.md: ADR-${n} has a file but no index entry`,
      );
    }
  }
  for (const n of indexed) {
    if (!numbers.includes(n)) {
      problems.push(
        `docs/reference/adr/README.md: index lists ADR-${n} but the file is gone`,
      );
    }
  }
  return problems;
}

// --- depends-on staleness propagation ------------------------------------
/**
 * A doc's own `generated.at` says when it was last touched, not whether the
 * thing it explains changed since. `depends-on` closes that gap: a doc that
 * names dependencies is reported when one of them was generated later than
 * itself.
 *
 * The key is a producer extension (`x-lucent-depends-on`): OKF has no notion of
 * "this concept is downstream of that one", and inventing an unprefixed key
 * would collide with whatever the spec defines next. A dependency may be
 * written as a document path (`docs/reference/x.md`) or as the spec-node id of
 * that document (`x-lucent-id: lucent-context-map`); both resolve to the same
 * file, so a spec node can name what it depends on without spelling a path
 * that moves.
 *
 * Deliberately advisory: an upstream edit does not always invalidate downstream
 * prose, so this never blocks — it names the pair to re-read.
 */
export function parseDependsOn(content: string | undefined): string[] {
  if (content === undefined) return [];
  const raw = parseFrontMatter(content);
  const value = raw['x-lucent-depends-on'];
  if (!value) return [];
  return value
    .split(/[,\s]+/)
    .map((v) => v.trim().replace(/^\[|\]$/g, ''))
    .filter(Boolean);
}

export function findStaleDependents(
  contentByPath: Record<string, string>,
): string[] {
  const advisories: string[] = [];
  const pathById = new Map<string, string>();
  for (const [path, content] of Object.entries(contentByPath)) {
    const id = parseFrontMatter(content)['x-lucent-id'];
    if (id) pathById.set(id, path);
  }
  for (const [path, content] of Object.entries(contentByPath)) {
    const deps = parseDependsOn(content);
    if (deps.length === 0) continue;
    const own = parseFrontMatter(content)['generated.at'];
    const ownMs = parseInstant(own);
    if (ownMs === null) continue;
    for (const dep of deps) {
      const depContent =
        contentByPath[dep] ?? contentByPath[pathById.get(dep) ?? ''];
      if (depContent === undefined) {
        advisories.push(`${path}: depends-on target not found: ${dep}`);
        continue;
      }
      const depUpdated = parseFrontMatter(depContent)['generated.at'];
      const depMs = parseInstant(depUpdated);
      if (depMs === null) continue;
      if (depMs > ownMs) {
        advisories.push(
          `${path}: re-read — dependency ${dep} changed ${depUpdated} (this doc: ${own})`,
        );
      }
    }
  }
  return advisories;
}

// --- change → doc linkage ------------------------------------------------
/**
 * Code that changes user-visible or contract behaviour must land with a docs
 * change in the same work: module intent lives in the code-adjacent README, and
 * durable facts live under `docs/`. Without this gate the "update the docs"
 * rule is on the honour system.
 *
 * Escape hatches, both explicit:
 * - an env bypass (`DOCS_EXEMPT=1`), for people who know why the rule does not
 *   apply (CI metadata changes, dependency bumps);
 * - a `docs-exempt: <reason>` marker anywhere in the changed files.
 */
export const DOCS_REQUIRED_WATCHED_PREFIXES: string[] = [
  'apps/monolith/src/',
  'apps/site/src/',
  'apps/lumine/src/',
  'admin/src/',
];

export const DOCS_EXEMPT_MARKER = 'docs-exempt:';

export function isDocsRequiredWatched(path: string): boolean {
  const p = path.replace(/\\/g, '/');
  if (!DOCS_REQUIRED_WATCHED_PREFIXES.some((prefix) => p.startsWith(prefix))) {
    return false;
  }
  // Specs and snapshots do not carry user-visible behaviour on their own.
  return !/\.(spec|test)\.[tj]sx?$/.test(p) && !p.includes('__snapshots__');
}

/** A change under `docs/`, or a module/feature README, satisfies the gate. */
export function isDocsUpdate(path: string): boolean {
  const p = path.replace(/\\/g, '/');
  if (p.startsWith('docs/')) return true;
  if (p.endsWith('README.md') && p.includes('/src/')) return true;
  return false;
}

export interface DocsRequiredInput {
  changedFiles: string[];
  /** Unified diff / file contents to scan for the exemption marker. */
  diffText?: string;
  exemptEnv?: boolean;
}

export type DocsRequiredReason =
  | 'no-watched-change'
  | 'docs-updated'
  | 'exempt-marker'
  | 'exempt-env'
  | 'docs-required';

export interface DocsRequiredResult {
  ok: boolean;
  reason: DocsRequiredReason;
  watched: string[];
}

export function evaluateDocsRequired(
  input: DocsRequiredInput,
): DocsRequiredResult {
  const changed = input.changedFiles.map((f) => f.replace(/\\/g, '/'));
  const watched = changed.filter(isDocsRequiredWatched);
  const docsUpdated = changed.some(isDocsUpdate);
  const exempt = Boolean(input.diffText?.includes(DOCS_EXEMPT_MARKER));

  let reason: DocsRequiredReason;
  if (watched.length === 0) reason = 'no-watched-change';
  else if (docsUpdated) reason = 'docs-updated';
  else if (exempt) reason = 'exempt-marker';
  else if (input.exemptEnv) reason = 'exempt-env';
  else reason = 'docs-required';

  return { ok: reason !== 'docs-required', reason, watched };
}

/** Reads a file list from `git` for the docs-required CLI. */
export function describeDocsRequired(result: DocsRequiredResult): string {
  switch (result.reason) {
    case 'no-watched-change':
      return 'docs-required: no behaviour-carrying code touched — nothing to document.';
    case 'docs-updated':
      return 'docs-required: a docs change is part of this work.';
    case 'exempt-marker':
      return `docs-required: exempted via "${DOCS_EXEMPT_MARKER}" marker.`;
    case 'exempt-env':
      return 'docs-required: exempted via DOCS_EXEMPT=1.';
    case 'docs-required':
      return [
        'docs-required: behaviour-carrying code changed without a docs change.',
        ...result.watched.map((f) => `  - ${f}`),
        '',
        'Fix: update `docs/**` (or the affected module README) in the same change,',
        `or add a "${DOCS_EXEMPT_MARKER} <reason>" marker, or run with DOCS_EXEMPT=1.`,
      ].join('\n');
  }
}

/** True when a docs file exists and is readable — used by CLI preflight. */
export function readIfExists(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, 'utf-8') : undefined;
}
