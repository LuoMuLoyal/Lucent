/**
 * Documentation build gate.
 *
 * ## What is checked
 *
 * The gate compares the **source tree** with the **synced tree** and fails when
 * the sync is incomplete. Nothing is enumerated by hand: every section, its
 * expected page count and every hand-written page are derived at run time.
 *
 *   1. every Markdown file under a source repository's `docs/`, `plans/` and
 *      README directories has a corresponding page on the site;
 *   2. every hand-written page under `content/nav/` exists on the site —
 *      navigation pages are the only files that do not come from a sync;
 *   3. no source contributes zero pages, which would otherwise pass 1 and 2
 *      while silently publishing nothing.
 *
 * A source that is missing entirely is an error from `createContext`, not an
 * empty section.
 *
 * Exit code 0 passes, 1 fails.
 */
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'

import { createContext, moduleDir } from './context.ts'
import type { SyncContext } from './context.ts'
import { isPublished, toSitePath } from './paths.ts'
import { buildSources, discover } from './sources.ts'
import { walk } from './walk.ts'

const ctx = createContext(moduleDir(import.meta.url))

/** Recursively count `.md` / `.mdx`; -1 when the directory is absent. */
async function countDocs(dir: string): Promise<number> {
  if (!existsSync(dir)) return -1
  let count = 0
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) count += await countDocs(full)
    else if (/\.mdx?$/.test(entry.name)) count++
  }
  return count
}

/** Every Markdown file a source should contribute, as a relative path. */
async function expectedPages(source: { name: string; root: string; readmeDirs: string[] }) {
  const expected: string[] = []
  const { jobs, readmeDirs } = discover(source as Parameters<typeof discover>[0])

  for (const job of jobs) {
    for (const file of await walk(job.from, true)) {
      if (!file.endsWith('.md')) continue
      const rel = relative(job.from, file).split('\\').join('/')
      // Same two rules the sync applies, imported rather than restated: a gate
      // with its own copy of the mapping can pass while the sync writes
      // something else.
      if (!isPublished(rel)) continue
      expected.push(`${job.to}/${toSitePath(rel)}`)
    }
  }

  for (const entry of readmeDirs) {
    const subdirs = (await readdir(entry.from, { withFileTypes: true })).filter((item) =>
      item.isDirectory(),
    )
    for (const sub of subdirs) {
      if (existsSync(join(entry.from, sub.name, 'README.md'))) {
        expected.push(`${entry.to}/${sub.name}.md`)
      }
    }
  }

  return expected
}

/** Every hand-written page the navigation overlay provides. */
async function expectedNavPages(context: SyncContext): Promise<string[]> {
  const navRoot = join(context.appRoot, 'content', 'nav')
  if (!existsSync(navRoot)) return []

  return (await walk(navRoot, true))
    .filter((file) => /\.mdx?$/.test(file))
    .map((file) => relative(navRoot, file).split('\\').join('/'))
}

const failures: string[] = []
const rows: string[] = []

// 1 + 3. Source pages must all be present, and no source may be empty.
const sources = buildSources(ctx)
for (const source of sources) {
  const expected = await expectedPages(source)
  if (expected.length === 0) {
    failures.push(`${source.name} contributed no pages — its source tree may be missing`)
    rows.push(`  FAIL ${source.name.padEnd(10)} 0 pages`)
    continue
  }

  let missing = 0
  for (const rel of expected) {
    if (!existsSync(join(ctx.contentDir, rel))) missing++
  }

  const present = await countDocs(join(ctx.contentDir, source.name))
  if (missing > 0) {
    failures.push(`${source.name}: ${missing} of ${expected.length} source pages did not reach the site`)
  }
  rows.push(
    `  ${missing === 0 ? 'ok  ' : 'FAIL'} ${source.name.padEnd(10)} ${String(present).padStart(4)} pages on site, ${expected.length} in source`,
  )
}

// 2. Hand-written navigation pages.
const navPages = await expectedNavPages(ctx)
let missingNav = 0
for (const rel of navPages) {
  if (!existsSync(join(ctx.contentDir, rel))) missingNav++
}
if (missingNav > 0) {
  failures.push(`${missingNav} of ${navPages.length} navigation pages are missing from the site`)
}
rows.push(
  `  ${missingNav === 0 ? 'ok  ' : 'FAIL'} ${'navigation'.padEnd(10)} ${String(navPages.length - missingNav).padStart(4)}/${navPages.length} pages present`,
)

console.log('Documentation gate\n')
for (const row of rows) console.log(row)

if (failures.length > 0) {
  console.error(`\nGate failed — ${failures.length} problem(s):`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}

console.log('\nGate passed.')
