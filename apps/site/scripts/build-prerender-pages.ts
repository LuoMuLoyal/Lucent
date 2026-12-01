/**
 * Materializes the list of documentation routes for the prerender step.
 *
 * ## Why this file exists
 *
 * TanStack Start discovers prerender candidates from the router tree, but it
 * deliberately skips any route whose path contains `$` — dynamic segments have
 * no single URL to render. Our entire documentation is one such catch-all
 * (`/docs/$`), so without an explicit list every page would come out as a
 * client-only route: the HTML would be an empty application shell and the docs
 * would stop being indexable.
 *
 * ## Why it reads the source instead of the filesystem
 *
 * The page list is not the file list. API reference pages are virtual: they
 * are generated from the OpenAPI spec at build time and exist only in memory.
 * A directory walk sees 517 files and misses 193 pages, and the miss is silent
 * — the build still succeeds and every API page 404s.
 *
 * `vite-node` runs this through Vite's module pipeline, so it loads the same
 * `source` object the app uses, including the MDX compiler and the OpenAPI
 * generator.
 *
 * Paths are written relative to the router base: no leading `/Lucent/`, since
 * the base is applied separately and repeating it yields a doubled prefix.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const appRoot = join(here, '..')
const outFile = join(here, 'generated', 'prerender-pages.json')

const server = await createServer({
  root: appRoot,
  configFile: join(appRoot, 'vite.config.ts'),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})

try {
  const { source } = (await server.ssrLoadModule('/src/lib/source.ts')) as {
    source: { getPages: () => { url: string }[] }
  }

  const pages = source
    .getPages()
    .map((page) => ({ path: page.url }))
    // De-duplicate defensively: a page reachable under two URLs would otherwise
    // be prerendered twice, and the second write would race the first.
    .filter((page, index, all) => all.findIndex((item) => item.path === page.path) === index)
    .sort((a, b) => a.path.localeCompare(b.path))

  await mkdir(dirname(outFile), { recursive: true })
  await writeFile(outFile, `${JSON.stringify(pages, null, 2)}\n`, 'utf8')

  console.log(`[prerender-pages] ${pages.length} route(s) -> ${outFile}`)
} finally {
  await server.close()
}
