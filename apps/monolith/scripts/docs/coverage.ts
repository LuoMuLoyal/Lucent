// Doc coverage shared logic — pure/testable. Node 26 native TS, ESM syntax.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

export const REPO_TIMEZONE = 'Asia/Shanghai';
export const STALE_DOC_THRESHOLD_DAYS = 90;

/** Canonical migration-log dir (new structure) and its legacy counterpart. */
export const MIGRATION_LOG_DIR = 'docs/logs/migration-log';
export const MIGRATION_LOG_DIR_LEGACY = 'docs/02-logs/migration-log';
/** Matches the migration log under both the new and the legacy dir. */
export const MIGRATION_LOG_PATH_RE =
  /^docs\/(?:02-logs|logs)\/migration-log\/.+\.md$/;

/**
 * Active docs that MUST stay fresh (2026-08-31 Diátaxis layout).
 * Deliberately NOT active: `docs/archive/**` (frozen history),
 * `docs/reference/generated/**` (build artifacts),
 * `docs/logs/migration-log/*` (append-only ledger, guarded by the
 * overwrite check instead of freshness).
 */
export const ACTIVE_DOC_PATTERNS: string[] = [
  'docs/README.md',
  'docs/explanation/*.md',
  'docs/reference/*.md',
  'docs/reference/adr/*.md',
  'docs/howto/*.md',
];

export function isActiveDoc(path: string): boolean {
  return ACTIVE_DOC_PATTERNS.some((p) => matchesPattern(path, p));
}

// --- YAML front-matter -------------------------------------------------
/**
 * Content docs that MUST carry OKF front-matter (`type` / `status` /
 * `generated`). `reference/` and `howto/` require it; `explanation/` is
 * gate-free (freshness still applies via git last-modified).
 *
 * ADRs are ordinary edited documents: a decision that no longer matches the
 * code is corrected in place, and one that a later ADR replaces is marked
 * `status: deprecated` + `superseded_by` so the freshness check leaves it
 * alone. Neither is exempt from carrying front-matter.
 */
export const FRONT_MATTER_REQUIRED_PATTERNS: string[] = [
  'docs/reference/*.md',
  'docs/reference/adr/*.md',
  'docs/howto/*.md',
];

/** Index pages that carry no dated content of their own. */
export const FRONT_MATTER_EXEMPT_PATHS: string[] = [
  'docs/reference/adr/README.md',
  'docs/index.md',
];

export function isFrontMatterRequired(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  if (FRONT_MATTER_EXEMPT_PATHS.includes(normalized)) return false;
  return FRONT_MATTER_REQUIRED_PATTERNS.some((p) => matchesPattern(path, p));
}

export interface DocFrontMatter {
  [key: string]: string | undefined;
}

/**
 * Parse a leading `---` YAML front-matter block (Obsidian-compatible).
 *
 * One level of nesting is flattened to `parent.child`, because the OKF trust
 * and lifecycle families are mappings of their own: `generated.by`,
 * `generated.at`. Deeper nesting is not needed by any rule here.
 */
export function parseFrontMatter(content: string): DocFrontMatter {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
  if (!match) return {};
  const fm: DocFrontMatter = {};
  let nestedParent: string | null = null;
  for (const line of match[1].split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const indented = /^[ \t]/.test(line);
    const kv = /^\s*([a-zA-Z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, key, value] = kv;
    if (!indented) {
      nestedParent = value.trim() === '' ? key : null;
      fm[key] = value.trim();
      continue;
    }
    if (nestedParent) fm[`${nestedParent}.${key}`] = value.trim();
  }
  return fm;
}

/**
 * The OKF lifecycle vocabulary (§5.4). A status outside this list is not
 * current knowledge: consumers exclude it when they filter, so a doc carrying
 * one is reported rather than silently skipped.
 */
export const OKF_STATUSES = ['draft', 'stable', 'deprecated'];

/** Docs that should carry OKF front-matter but do not (or have an empty block). */
export function findDocsMissingFrontMatter(
  activeDocs: string[],
  contentByPath: Record<string, string>,
): string[] {
  return activeDocs.filter((path) => {
    if (!isFrontMatterRequired(path)) return false;
    const content = contentByPath[path];
    if (content === undefined) return false;
    const fm = parseFrontMatter(content);
    return !(fm.type && fm.status && fm['generated.by'] && fm['generated.at']);
  });
}

/**
 * Published pages that must name themselves for the site sidebar.
 *
 * `packages/sync` names every page `frontmatter.title` → first `# H1` →
 * `Untitled`, and that H1 fallback is what these surfaces get wrong: module
 * READMEs are headed by the bare module name and several reference/howto pages
 * are headed in English, so the sidebar shows `record` or
 * `Environment Variables`. Writing `title:` is the only way to control it — see
 * `docs/howto/build-and-publish-site.md`.
 *
 * `README.md` files are not published at all (the sync skips them; every
 * directory already has a hand-written landing page), except the module ones,
 * which the sync republishes as `modules/<name>.md`.
 */
export const TITLE_REQUIRED_PATTERNS: string[] = [
  'docs/explanation/*.md',
  'docs/howto/*.md',
  'docs/reference/*.md',
  'docs/reference/adr/*.md',
  'docs/specs/*.md',
  'docs/TODO.md',
  'plans/*.md',
  'apps/monolith/src/modules/*/README.md',
];

/**
 * The one place the module tree is named.
 *
 * Path-prefix claims about `src/modules` are easy to get wrong from the repo
 * root: `src/modules` does not exist there, it is `apps/monolith/src/modules`,
 * and a check built on the wrong one skips itself silently instead of failing.
 * Both the title rule and the module-README gate resolve through this constant.
 */
export const MODULES_DIR = 'apps/monolith/src/modules';

const MODULE_README_PREFIX = `${MODULES_DIR}/`;

export function isTitleRequired(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  const isModuleReadme = normalized.startsWith(MODULE_README_PREFIX);
  if (!isModuleReadme && (normalized.split('/').pop() ?? '') === 'README.md') {
    return false;
  }
  return TITLE_REQUIRED_PATTERNS.some((p) => matchesPattern(normalized, p));
}

/** Published pages whose sidebar name would silently fall back to the H1. */
export function findDocsMissingTitle(
  candidates: string[],
  contentByPath: Record<string, string>,
): string[] {
  return candidates.filter((path) => {
    if (!isTitleRequired(path)) return false;
    const content = contentByPath[path];
    if (content === undefined) return false;
    return !parseFrontMatter(content).title;
  });
}

/**
 * Active docs that need a re-read: `stale_after` has passed, or — when the
 * concept declares none — `generated.at` is older than thresholdDays.
 *
 * OKF §5.5 makes `stale_after` the normative freshness signal and says not to
 * invent one when no review date is known, so the age rule is the fallback
 * rather than a replacement.
 */
export function getStaleByFrontMatter(
  activeDocs: string[],
  contentByPath: Record<string, string>,
  today: string,
  thresholdDays = STALE_DOC_THRESHOLD_DAYS,
): string[] {
  const todayMs = Date.parse(today);
  return activeDocs.filter((path) => {
    const content = contentByPath[path];
    if (content === undefined) return false;
    const fm = parseFrontMatter(content);
    // A draft is knowingly incomplete; anything outside the vocabulary is not
    // current knowledge.
    if (fm.status && fm.status !== 'stable') return false;
    const staleAfter = parseInstant(fm.stale_after);
    if (staleAfter !== null) return todayMs >= staleAfter;
    const generated = parseInstant(fm['generated.at']);
    if (generated === null) return false;
    return todayMs - generated > thresholdDays * 86_400_000;
  });
}

/**
 * Parses an OKF timestamp (§5): a full RFC 3339 date-time, or a date whose
 * meaning is the start of that day in UTC.
 *
 * The value reaches here still quoted — producers are told to quote anything
 * that looks like a number or a boolean, and every timestamp field is one —
 * so the quotes are removed before parsing. Without this, `Date.parse` sees a
 * string starting with `"`, returns NaN, and every freshness comparison
 * silently reports "fresh".
 */
export function parseInstant(raw: string | undefined): number | null {
  if (!raw) return null;
  const value = raw.replace(/^['"]|['"]$/g, '').trim();
  if (value === '') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Docs explicitly marked `status: deprecated` but still on the active tree. */
export function findStaleStatusDocs(
  activeDocs: string[],
  contentByPath: Record<string, string>,
): string[] {
  return activeDocs.filter((path) => {
    const content = contentByPath[path];
    if (content === undefined) return false;
    // A superseded ADR stays at its path on purpose (OKF §5.4 keeps retired
    // concepts in place for links and history); everywhere else a deprecated
    // concept is content that should have moved to docs/archive/.
    if (path.replace(/\\/g, '/').startsWith('docs/reference/adr/'))
      return false;
    return parseFrontMatter(content).status === 'deprecated';
  });
}

/**
 * Docs marked `status: deprecated`: exempt from the git last-modified
 * freshness check, but still must carry valid front-matter.
 */
export function isFrozenDoc(content: string | undefined): boolean {
  if (content === undefined) return false;
  return parseFrontMatter(content).status === 'deprecated';
}

/**
 * Paths that are NOT marked `status: frozen` in their front-matter. The git
 * last-modified freshness check uses this so frozen docs stay exempt without
 * duplicating the front-matter gate at every call site.
 */
export function withoutFrozenDocs(
  paths: string[],
  contentByPath: Record<string, string>,
): string[] {
  return paths.filter((path) => !isFrozenDoc(contentByPath[path]));
}

// --- Glob matching ------------------------------------------------------
// `*` matches a single path segment; `**` matches multiple segments.
// Used by the front-matter / active-doc pattern lists below.
export function globToRegExp(pattern: string): RegExp {
  const buffer: string[] = ['^'];
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === '*') {
      if (i + 1 < pattern.length && pattern[i + 1] === '*') {
        buffer.push('.*');
        i++;
      } else {
        buffer.push('[^/]*');
      }
      continue;
    }
    if ('\\.[]{}()+-?^$|'.includes(char)) {
      buffer.push(`\\${char}`);
    } else {
      buffer.push(char);
    }
  }
  buffer.push('$');
  return new RegExp(buffer.join(''));
}

export function matchesPattern(filePath: string, pattern: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return globToRegExp(pattern).test(normalized);
}

// --- YAML front-matter -------------------------------------------------
export function getTodayDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: REPO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map: Record<string, string> = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

export function getTodayLogPath(): string {
  return `${MIGRATION_LOG_DIR}/${getTodayDate()}.md`;
}

// --- Verify mode --------------------------------------------------------
const PLAN_REF = /(?:plans\/[\w./-]+\.md|\.trae\/specs\/[\w./-]+)/g;

export function extractPlanReferences(content: string): string[] {
  return [...new Set(content.match(PLAN_REF) ?? [])];
}

export function hasMultipleH1(content: string): boolean {
  let inFence = false;
  let h1Count = 0;
  for (const line of content.split('\n')) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence && /^#\s+/.test(line)) h1Count++;
  }
  return h1Count > 1;
}

/** Active docs whose last git modification is older than thresholdDays. */
export function getStaleDocs(
  activeDocs: string[],
  lastModifiedByPath: Record<string, string>,
  today: string,
  thresholdDays = STALE_DOC_THRESHOLD_DAYS,
): string[] {
  const todayMs = Date.parse(today);
  return activeDocs.filter((path) => {
    const d = lastModifiedByPath[path];
    if (!d) return false; // untracked → skip
    const ms = Date.parse(d);
    if (Number.isNaN(ms)) return false;
    return todayMs - ms > thresholdDays * 86_400_000;
  });
}

/**
 * Module dirs under `src/modules/*` intentionally exempt from documentation
 * governance coverage checks. Keep this list minimal — document the reason
 * next to each entry.
 */
export const EXEMPT_MODULE_PATTERNS: string[] = [];

/**
 * Module dirs under `src/modules/*` without a code-adjacent `README.md`.
 * New modules must ship with a `src/modules/<m>/README.md` so their changes
 * are governed. `readmeExists` is injectable so the branch is testable;
 * `exemptions` skips documented exceptions.
 */
export function findUncoveredModuleDirs(
  moduleDirs: string[],
  readmeExists: (dir: string) => boolean,
  exemptions: string[] = EXEMPT_MODULE_PATTERNS,
): string[] {
  return moduleDirs.filter(
    (dir) => !exemptions.includes(dir) && !readmeExists(dir),
  );
}

/**
 * Module dirs under `MODULES_DIR` that have no code-adjacent `README.md`.
 *
 * Reads the tree itself so the gate cannot be pointed at a path that does not
 * exist: `undefined` means the module tree is absent (the gate has nothing to
 * say), never "no modules found" — the two are different failures and only one
 * of them is legitimate.
 */
export function findModulesMissingReadme(
  repoRoot: string,
  exemptions: string[] = EXEMPT_MODULE_PATTERNS,
): string[] | undefined {
  const modulesDir = resolve(repoRoot, ...MODULES_DIR.split('/'));
  if (!existsSync(modulesDir)) return undefined;
  const moduleDirs = readdirSync(modulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  return findUncoveredModuleDirs(
    moduleDirs,
    (dir) => existsSync(resolve(modulesDir, dir, 'README.md')),
    exemptions,
  );
}

export function collectVerifyProblems(
  repoRoot: string,
  logFiles: string[],
  todayLogPath: string,
): string[] {
  const problems: string[] = [];
  for (const log of logFiles) {
    const full = resolve(repoRoot, log);
    if (!existsSync(full)) continue;
    const content = readFileSync(full, 'utf-8');
    for (const ref of extractPlanReferences(content)) {
      // Skip references explicitly marked as deleted ("计划文件已删" nearby).
      const idx = content.indexOf(ref);
      const context = content.slice(
        Math.max(0, idx - 20),
        idx + ref.length + 20,
      );
      if (context.includes('已删') || context.includes('已删除')) continue;
      // `.trae/specs/` refs live at the workspace root (one level above the repo);
      // `plans/` refs are repo-local.
      const refPath = ref.startsWith('.trae/')
        ? resolve(repoRoot, '..', ref)
        : resolve(repoRoot, ref);
      if (!existsSync(refPath)) {
        // Only today's log is authoring-time. Orphan plan references in
        // history are expected: AGENTS rules delete plans after completion.
        if (log === todayLogPath) {
          problems.push(`${log}: orphan plan/spec reference "${ref}"`);
        }
      }
    }
    if (hasMultipleH1(content)) {
      problems.push(
        `${log}: multiple H1 headings (keep one "# title", use "##" for sections)`,
      );
    }
  }
  return problems;
}
