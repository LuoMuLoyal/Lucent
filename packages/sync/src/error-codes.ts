/**
 * Error code reference pages.
 *
 * ## Why these pages are generated
 *
 * `apps/monolith/src/common/api/problem-catalog.ts` is the registry: it maps each
 * `ProblemCode` to an HTTP status, an i18n title/detail key and whether a caller
 * may retry. The i18n bundles hold the text for those keys.
 *
 * A hand-written reference would be a second copy of that registry, and its
 * failure mode is quiet: a code added to the catalog never appears on the site,
 * and a changed status keeps showing the old value — with no build failure.
 * Reading both sources and emitting the pages makes drift impossible.
 *
 * ## Why a directory, not one table
 *
 * One page per code, grouped under its HTTP status. A single table is easier to
 * generate but harder to cite: support replies and client code link to a specific
 * code, and an anchor inside a 47-row table is not a stable target.
 *
 * ## Why the directory is cleared first
 *
 * `sync` only wipes `content/docs/{lucent,luminous}`. These pages live in a
 * sibling directory that nothing else manages, so without an explicit clean a
 * code removed from the catalog would keep its page on the site forever.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { SyncContext } from './context.ts'

/** One registry entry, as read from the catalog source. */
interface ProblemEntry {
  code: string
  status: number
  titleKey: string
  detailKey: string
  retryable: boolean
}

/** The catalog plus the English text for each entry. */
interface CatalogEntry extends ProblemEntry {
  title: string
  detail: string
}

/**
 * Parse the `definitions` object out of the catalog source.
 *
 * This is a targeted read, not a full TypeScript parse: the object is a literal
 * map of `CODE: { status, titleKey, detailKey, retryable }` and has been for its
 * whole life. If its shape changes this throws rather than emitting pages with
 * missing columns — a loud failure is the point.
 */
function parseCatalog(source: string): ProblemEntry[] {
  const start = source.indexOf('const definitions')
  if (start === -1) throw new Error('problem-catalog.ts: `const definitions` not found')

  const end = source.indexOf('\n}', start)
  if (end === -1) throw new Error('problem-catalog.ts: end of `definitions` not found')

  const block = source.slice(start, end)
  const entries: ProblemEntry[] = []

  // Each entry starts at two spaces; its closing brace repeats that indent.
  const entryPattern = /^ {2}([A-Z][A-Z0-9_]*):\s*\{([\s\S]*?)^ {2}\}/gm
  for (const match of block.matchAll(entryPattern)) {
    const [, code, body] = match

    const status = /status:\s*(\d+)/.exec(body)
    const titleKey = /titleKey:\s*['"]([^'"]+)['"]/.exec(body)
    const detailKey = /detailKey:\s*['"]([^'"]+)['"]/.exec(body)
    const retryable = /retryable:\s*(true|false)/.exec(body)

    if (!status || !titleKey || !detailKey || !retryable) {
      throw new Error(
        `problem-catalog.ts: ${code} is missing one of status/titleKey/detailKey/retryable`,
      )
    }

    entries.push({
      code,
      status: Number(status[1]),
      titleKey: titleKey[1],
      detailKey: detailKey[1],
      retryable: retryable[1] === 'true',
    })
  }

  if (entries.length === 0) {
    throw new Error('problem-catalog.ts: no entries parsed — the definitions shape changed')
  }

  return entries
}

/** Read a locale's `common.json` into a flat key map. */
async function readLocale(repoRoot: string, locale: string): Promise<Record<string, string>> {
  const path = join(repoRoot, 'apps', 'monolith', 'src', 'i18n', locale, 'common.json')
  const raw = await readFile(path, 'utf8')

  const parsed = JSON.parse(raw) as Record<string, unknown>
  const flat: Record<string, string> = {}
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === 'string') flat[key] = value
  }
  return flat
}

/**
 * Resolve an i18n key against a locale bundle.
 *
 * The catalog writes fully-qualified keys (`common.problem_auth_required_title`):
 * `common` is the namespace, and everything after the dot is the key inside
 * `common.json`. Looking the qualified string up directly finds nothing, which
 * would put the raw key on the page — visibly wrong, but only if someone reads
 * the page.
 */
function lookup(bundle: Record<string, string>, key: string): string {
  const bare = key.includes('.') ? key.slice(key.indexOf('.') + 1) : key
  return bundle[bare] ?? key
}

/** A URL segment for a code: `AUTH_REQUIRED` -> `auth-required`. */
function toSlug(code: string): string {
  return code.toLowerCase().replace(/_/g, '-')
}

/** Quote a value for YAML front matter. */
function yaml(value: string): string {
  return JSON.stringify(value)
}

/**
 * Escape text for MDX prose.
 *
 * The i18n strings are written for a runtime formatter that substitutes
 * `{minutes}`-style placeholders. In MDX, `{` opens a JavaScript expression, so
 * the page fails to compile with `minutes is not defined` — a build error that
 * names a variable nobody wrote.
 *
 * Only the characters MDX treats specially are replaced; the braces stay
 * readable as placeholders in the rendered page.
 */
function mdxText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;')
    .replace(/\|/g, '\\|')
    .replace(/\n+/g, ' ')
}

/** One page per code. */
function renderCodePage(entry: CatalogEntry): string {
  return [
    '---',
    `title: ${yaml(entry.code)}`,
    `description: ${yaml(`${entry.status} — ${entry.title}`)}`,
    '---',
    '',
    `**HTTP status:** ${entry.status}`,
    '',
    `**Retryable:** ${entry.retryable ? 'yes' : 'no'}`,
    '',
    entry.detail && mdxText(entry.detail),
    '',
    '## Response',
    '',
    'The body is `application/problem+json` ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)):',
    '',
    '```json',
    JSON.stringify(
      {
        type: `https://lucent.dev/problems/${toSlug(entry.code)}`,
        title: entry.title,
        status: entry.status,
        detail: entry.detail,
        code: entry.code,
        retryable: entry.retryable,
      },
      null,
      2,
    ),
    '```',
    '',
    // MDX comments are `{/* */}`; the HTML form is a parse error, because `<`
    // starts a JSX element and `!` cannot begin a tag name.
    '{/* Generated from apps/monolith/src/common/api/problem-catalog.ts and the',
    '    en locale bundle. Edit the catalog, not this file. */}',
    '',
  ].join('\n')
}

/** The section index: codes grouped by status. */
function renderIndex(entries: CatalogEntry[]): string {
  const byStatus = new Map<number, CatalogEntry[]>()
  for (const entry of entries) {
    const list = byStatus.get(entry.status) ?? []
    list.push(entry)
    byStatus.set(entry.status, list)
  }

  const sections = [...byStatus.keys()]
    .sort((a, b) => a - b)
    .map((status) => {
      const rows = byStatus
        .get(status)!
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((entry) => `| [\`${entry.code}\`](./${toSlug(entry.code)}) | ${mdxText(entry.title)} | ${entry.retryable ? 'yes' : 'no'} |`)

      return [`## ${status}`, '', '| Code | Title | Retryable |', '| --- | --- | --- |', ...rows, ''].join('\n')
    })

  return [
    '---',
    'title: Error codes',
    'description: Every problem code the API can return, grouped by HTTP status.',
    '---',
    '',
    'The API reports failures as `application/problem+json` ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)).',
    'Every response carries a stable `code`; clients branch on it rather than on the message.',
    '',
    `${entries.length} codes across ${byStatus.size} statuses.`,
    '',
    ...sections,
  ].join('\n')
}

/**
 * Generate `content/docs/errors/**`.
 *
 * @returns the number of code pages written, excluding the index
 */
export async function generateErrorCodes(ctx: SyncContext): Promise<number> {
  const catalogPath = join(
    ctx.repoRoot,
    'apps',
    'monolith',
    'src',
    'common',
    'api',
    'problem-catalog.ts',
  )

  const catalog = await readFile(catalogPath, 'utf8')
  const english = await readLocale(ctx.repoRoot, 'en')

  const entries: CatalogEntry[] = parseCatalog(catalog).map((entry) => ({
    ...entry,
    title: lookup(english, entry.titleKey),
    detail: lookup(english, entry.detailKey),
  }))

  const outDir = join(ctx.contentDir, 'errors')
  // Removed wholesale: a code dropped from the catalog must lose its page too,
  // and nothing else owns this directory.
  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })

  await writeFile(join(outDir, 'index.mdx'), renderIndex(entries), 'utf8')

  for (const entry of entries) {
    await writeFile(join(outDir, `${toSlug(entry.code)}.mdx`), renderCodePage(entry), 'utf8')
  }

  return entries.length
}

/** Whether generated error pages are present (used by the gate). */
export function errorPagesExist(ctx: SyncContext): boolean {
  return existsSync(join(ctx.contentDir, 'errors', 'index.mdx'))
}
