/**
 * Orchestration: clear, copy, overlay hand-written navigation, self-check.
 *
 * This module owns ordering and counts only. Discovery lives in `sources.ts`,
 * traversal in `walk.ts`, and the Markdown-to-MDX transform in `page.ts`.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import type { SyncContext } from './context.ts'
import { generateErrorCodes } from './error-codes.ts'
import { escapeMdx } from './escape.ts'
import { writeLlmsTxt, writeRawBundles } from './llms.ts'
import { assertCopiesIgnored, copyNav } from './nav.ts'
import { buildPage } from './page.ts'
import { isPublished, toSitePath } from './paths.ts'
import { createReport, type Report } from './report.ts'
import { buildSources, discover } from './sources.ts'
import { walk } from './walk.ts'

/**
 * Transform one source document into a site page.
 *
 * The title is lifted out of the body, the front matter is normalized, and the
 * prose is MDX-escaped. Escaping happens after the split, so front matter and
 * fenced code blocks are never rewritten.
 */
export function transformDoc(raw: string): string {
  const page = buildPage(raw, {})
  const match = /^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/.exec(page)

  // `buildPage` always emits front matter; a non-match would mean the two
  // modules disagree, which is a bug worth surfacing rather than papering over.
  if (!match) throw new Error('buildPage produced a page without front matter')

  const [, frontmatter, body] = match
  return `---\n${frontmatter}\n---\n\n${escapeMdx(body).trimStart()}`
}

/**
 * Run a full sync.
 *
 * The destination subtrees are deleted first: a source file that was removed
 * must not linger on the site after the next sync.
 */
export async function sync(ctx: SyncContext): Promise<Report> {
  const report = createReport()
  const sources = buildSources(ctx)

  for (const source of sources) {
    await rm(join(ctx.contentDir, source.name), { recursive: true, force: true })
  }

  const writePage = async (raw: string, destRel: string, section: string): Promise<void> => {
    const dest = join(ctx.contentDir, destRel)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, transformDoc(raw), 'utf8')

    report.written++
    report.bySection.set(section, (report.bySection.get(section) ?? 0) + 1)
  }

  for (const source of sources) {
    const { jobs, readmeDirs } = discover(source)

    for (const job of jobs) {
      for (const file of await walk(job.from, true)) {
        if (!file.endsWith('.md')) {
          report.skipped++
          continue
        }

        const rel = relative(job.from, file).split('\\').join('/')

        // Directory indexes are not pages here; see `isPublished`.
        if (!isPublished(rel)) {
          report.skipped++
          continue
        }

        await writePage(await readFile(file, 'utf8'), `${job.to}/${toSitePath(rel)}`, job.label)
      }
    }

    for (const entry of readmeDirs) {
      const subdirs = (await readdir(entry.from, { withFileTypes: true })).filter((item) =>
        item.isDirectory(),
      )
      for (const sub of subdirs) {
        const readme = join(entry.from, sub.name, 'README.md')
        if (!existsSync(readme)) {
          report.skipped++
          continue
        }
        await writePage(await readFile(readme, 'utf8'), `${entry.to}/${sub.name}.md`, entry.to)
      }
    }
  }

  // Navigation goes last: the loops above cleared the destination.
  report.navCopied = await copyNav(ctx)
  await assertCopiesIgnored(ctx)

  // Generated pages, written after the navigation overlay so a re-run replaces
  // them rather than appending to what the copy left behind.
  report.errorCodes = await generateErrorCodes(ctx)

  // Agent-facing artifacts come last: both are built by reading the finished
  // tree, so anything written later would be missing from them.
  report.rawBundleFiles = await writeRawBundles(ctx)
  report.llmsEntries = await writeLlmsTxt(ctx)

  // compodoc is not copied: `pnpm docs:compodoc` writes straight into
  // `apps/site/public/compodoc`, so there is nothing to move here.

  return report
}
