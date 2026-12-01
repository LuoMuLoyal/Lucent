/**
 * Emits the static search index.
 *
 * ## Why this is a script and not a route
 *
 * TanStack Start's prerender step renders HTML routes only; it never invokes
 * an API route handler. The fumadocs `staticGET()` handler therefore has no
 * way to run during a static build.
 *
 * This script imports the content source through Vite's SSR module runner, so
 * it sees the same compiled MDX the app sees, and asks fumadocs to serialize
 * the whole index to `dist/client/api/search.json`. The client downloads that
 * file once and searches it locally (`src/components/search.tsx`).
 *
 * Run it after `vite build`, because the output directory must already exist.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const appRoot = join(here, '..')
const outFile = join(appRoot, 'dist', 'client', 'api', 'search.json')

/**
 * The subset of `fumadocs-core`'s `LoaderOutput` this script touches.
 *
 * Modules come back untyped from `ssrLoadModule`, so the shape is declared
 * here rather than inferred from the app's own types.
 */
interface SiteSource {
  getPages: () => {
    url: string
    // Optional because the page-data union includes shapes where `title` may be
    // absent; the index fills in the URL as a fallback.
    data: { title?: string; description?: string; structuredData: unknown }
  }[]
}

interface SearchApi {
  staticGET: () => Promise<Response>
}

interface SearchServerModule {
  createSearchAPI: (
    type: 'advanced',
    options: { indexes: { title: string; description?: string; url: string; id: string; structuredData: unknown }[] },
  ) => SearchApi
}

const server = await createServer({
  root: appRoot,
  configFile: join(appRoot, 'vite.config.ts'),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'warn',
})

try {
  const [sourceModule, searchModule] = await Promise.all([
    server.ssrLoadModule('/src/lib/source.ts') as Promise<{ source: SiteSource }>,
    server.ssrLoadModule('fumadocs-core/search/server') as Promise<SearchServerModule>,
  ])

  const { source } = sourceModule
  const { createSearchAPI } = searchModule

  const search = createSearchAPI('advanced', {
    indexes: source.getPages().map((page) => ({
      title: page.data.title ?? page.url,
      description: page.data.description,
      url: page.url,
      id: page.url,
      structuredData: page.data.structuredData,
    })),
  })

  const response = await search.staticGET()
  const body = await response.text()

  await mkdir(dirname(outFile), { recursive: true })
  await writeFile(outFile, body, 'utf8')

  console.log(`[search-index] wrote ${outFile} (${body.length} bytes)`)
} finally {
  await server.close()
}
