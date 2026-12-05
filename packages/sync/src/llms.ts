/**
 * The machine-readable index of this documentation, generated after the site
 * tree is complete.
 *
 * `public/llms.txt` lists every page, grouped by section, with the one-line
 * `description` from its front matter: the "what is here" answer an agent needs
 * before it fetches anything.
 *
 * ## Why the list is built from the synced tree, not from the sources
 *
 * The list must describe what is actually published. Building it from the
 * source repositories would mean re-implementing the discovery rules, the
 * README-to-page mapping and the `isPublished` filter — a second copy that can
 * disagree with the sync while still looking plausible. Reading
 * `content/docs/**` after the sync makes disagreement impossible.
 *
 * ## Why there is no second copy of the corpus
 *
 * Every page here is already compiled from its source document by fumadocs, and
 * that compilation is the one that matters: MDX would otherwise choke on a
 * generic (`Map<string>`) or a placeholder (`{id}`), so the synced tree is the
 * escaped form, not something to hand to a reader as prose. The unescaped
 * document lives in the source repository, which is where an agent that wants
 * to edit should go. Shipping a third copy under `public/` would be a third
 * thing to keep in step and a third thing to be wrong.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import type { SyncContext } from './context.ts'
import { readField, splitFrontmatter } from './page.ts'
import { buildSources } from './sources.ts'
import { walk } from './walk.ts'

/**
 * Origin the site is published under, without the deployment prefix.
 *
 * Must stay in step with `base` in `apps/site/vite.config.ts` and `BASE_PATH`
 * in `apps/site/src/lib/sites.ts`. The prefix half is read from the Vite config
 * at run time (see [deploymentPrefix]) so the three cannot drift apart
 * silently; the host half has no other machine-readable home.
 */
const SITE_ORIGIN = 'https://luomuloyal.github.io'

/**
 * Documentation root, matching `docsPath` in `apps/site/src/lib/sites.ts` and
 * `baseUrl` in `apps/site/src/lib/source.ts`.
 *
 * A wrong value here would produce plausible-looking dead URLs, so the gate in
 * `verify-docs.ts` resolves every generated link back to a file on disk instead
 * of trusting this constant.
 */
const DOCS_ROUTE = '/docs'

/**
 * Read the deployment prefix from `vite.config.ts`.
 *
 * This is deliberately a parse of the one declaration rather than a second
 * constant: the prefix is already documented as a three-way coupling, and a
 * fourth copy is a fourth way to be wrong. Failing loudly beats guessing —
 * every URL in `llms.txt` would otherwise be wrong in the same way at once.
 */
export async function deploymentPrefix(ctx: SyncContext): Promise<string> {
  const configPath = join(ctx.appRoot, 'vite.config.ts')
  const source = await readFile(configPath, 'utf8')
  const match = /const BASE_PATH = '([^']+)'/.exec(source)
  if (!match) {
    throw new Error(
      `Could not read BASE_PATH from ${configPath}.\n` +
        '  llms.txt builds absolute URLs from it; update the pattern in packages/sync/src/llms.ts if the declaration moved.',
    )
  }
  return match[1].replace(/\/$/, '')
}

/** One published route. */
interface Entry {
  /** Route path without the deployment prefix, e.g. `/docs/lucent/architecture`. */
  route: string
  /**
   * Top-level group, taken from the file's directory rather than the route: a
   * section landing page (`lucent/index.mdx`) has the route `/docs/lucent`,
   * which would otherwise read as a top-level page.
   */
  group: string
  title: string
  description?: string
}

/** Front-matter title and description, falling back to the first heading. */
function readMeta(raw: string): { title: string; description?: string } {
  const { frontmatter, body } = splitFrontmatter(raw)
  const heading = /^#\s+(.+?)\s*$/m.exec(body)
  return {
    title: readField(frontmatter, 'title') ?? heading?.[1] ?? 'Untitled',
    description: readField(frontmatter, 'description'),
  }
}

/** Every page the synced tree and the navigation overlay put on the site. */
async function collectEntries(ctx: SyncContext): Promise<Entry[]> {
  const entries: Entry[] = []
  for (const file of await walk(ctx.contentDir, true)) {
    if (!/\.mdx?$/.test(file)) continue

    const rel = relative(ctx.contentDir, file).split('\\').join('/')
    const route = `${DOCS_ROUTE}/${rel.replace(/\.mdx?$/, '')}`.replace(/\/index$/, '')
    const { title, description } = readMeta(await readFile(file, 'utf8'))
    entries.push({ route, group: rel.includes('/') ? rel.split('/')[0] : '', title, description })
  }
  return entries.sort((a, b) => a.route.localeCompare(b.route))
}

/** Write `public/llms.txt`; returns the number of routes listed. */
export async function writeLlmsTxt(ctx: SyncContext): Promise<number> {
  const origin = `${SITE_ORIGIN}${await deploymentPrefix(ctx)}`
  const entries = await collectEntries(ctx)

  const sections = new Map<string, Entry[]>()
  for (const entry of entries) {
    sections.set(entry.group, [...(sections.get(entry.group) ?? []), entry])
  }

  const lines: string[] = [
    '# Lumos documentation',
    '',
    '> Documentation for Lucent (NestJS backend and web apps) and Luminous (Flutter client):',
    '> architecture decisions, reference material and operational how-tos. One concept per',
    '> Markdown file in an Open Knowledge Format v0.3 bundle.',
    '',
    'Every entry below is an HTML page. The Markdown it is compiled from lives in the',
    'source repositories (`Lucent/docs/`, `Luminous/docs/`), which is where to go to read',
    'or edit a concept as prose — the site tree holds the MDX-escaped form.',
  ]

  const order = [...sections.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))
  for (const key of order) {
    const group = sections.get(key)!
    lines.push('', `## ${key === '' ? 'Overview' : key}`, '')
    for (const entry of group) {
      const note = entry.description ? `: ${entry.description}` : ''
      lines.push(`- [${entry.title}](${origin}${entry.route})${note}`)
    }
  }

  // The API reference is not in the content tree: it is compiled from the
  // OpenAPI document at build time, so there is no file to walk. It gets one
  // entry per section instead of ~200 per operation.
  const spec = join(ctx.repoRoot, 'docs', 'reference', 'generated', 'openapi.json')
  if (existsSync(spec)) {
    lines.push(
      '',
      '## api',
      '',
      `- [API reference](${origin}${DOCS_ROUTE}/api): every endpoint, generated from the OpenAPI document in Lucent/docs/reference/generated/openapi.json`,
    )
  }
  lines.push('')

  const dest = join(ctx.appRoot, 'public', 'llms.txt')
  await mkdir(dirname(dest), { recursive: true })
  await writeFile(dest, lines.join('\n'), 'utf8')
  return entries.length
}
