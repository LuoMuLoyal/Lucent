/**
 * Materializes the list of documentation routes for the prerender step.
 *
 * ## Why this file exists
 *
 * TanStack Start discovers prerender candidates from the router tree, but it
 * deliberately skips any route whose path contains `$` — dynamic segments have
 * no single URL to render. Our entire documentation is one such catch-all
 * (`/docs/$`), so every page would come out as a client-only route: the HTML
 * would be an empty application shell and the docs would stop being indexable.
 *
 * `vite.config.ts` therefore reads the route list produced here and hands it
 * to `prerender.pages`. Runs as `prebuild`, before `vite build`.
 *
 * Paths are written relative to the router base: no leading `/Lucent/`, since
 * the base is applied separately and repeating it yields a doubled prefix.
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const appRoot = join(here, '..')
const contentRoot = join(appRoot, 'content', 'docs')
const outFile = join(here, 'generated', 'prerender-pages.json')

/** A prerender target: TanStack Start keys pages by a relative path. */
interface PrerenderPage {
  path: string
}

/** Every `.md`/`.mdx` under `dir`, as a docs route path. */
async function collect(dir: string, acc: PrerenderPage[]): Promise<PrerenderPage[]> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    // A missing content directory is legitimate before the first sync: the
    // build then prerenders only the landing page.
    return acc
  }

  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await collect(full, acc)
      continue
    }
    if (!/\.mdx?$/.test(entry.name)) continue

    const rel = relative(contentRoot, full).split('\\').join('/').replace(/\.mdx?$/, '')
    // `index` files address their directory; a directory-level `meta.json`
    // carries ordering only and is not a page.
    const routePath = rel === 'index' ? '/docs' : `/docs/${rel.replace(/\/index$/, '')}`
    acc.push({ path: routePath })
  }
  return acc
}

const pages = await collect(contentRoot, [])
await mkdir(dirname(outFile), { recursive: true })
await writeFile(outFile, `${JSON.stringify(pages, null, 2)}\n`, 'utf8')

console.log(`[prerender-pages] ${pages.length} documentation route(s) -> ${outFile}`)
