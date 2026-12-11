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
 * the index to `dist/client/api/search.json`. The client downloads that file
 * once and searches it locally (`src/components/search.tsx`).
 *
 * The record shape comes from `src/lib/search-index.ts`, the same module the
 * prerendered route uses — a second copy here would let the shipped index
 * differ from the one the app expects.
 *
 * Run it after `vite build`, because the output directory must already exist.
 */
import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { createServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const appRoot = join(here, '..', '..')
const outFile = join(appRoot, 'dist', 'client', 'api', 'search.json')

/**
 * The slice of each module this script touches.
 *
 * `ssrLoadModule` returns `any`, so these declarations are what keeps the call
 * sites checked. They mirror `src/lib/search-index.ts` without importing it:
 * the real module is loaded through Vite, not through Node's resolver.
 */
interface IndexablePage {
  url: string
  data: {
    title?: string
    description?: string
    structuredData?: unknown
  }
}

interface SimpleSearchRecord {
  title: string
  description?: string
  url: string
  content: string
}

interface SourceModule {
  source: { getPages: () => IndexablePage[] }
}

interface IndexModule {
  toSearchIndex: (pages: IndexablePage[]) => Promise<SimpleSearchRecord[]>
}

interface SearchModule {
  createSearchAPI: (
    type: 'simple',
    options: {
      indexes: SimpleSearchRecord[]
      /**
       * ZBSearch (the engine fumadocs wraps) keeps a second copy of every
       * sortable string under `sorting.sorts`. Nothing in this site sorts the
       * index, and `content` was almost the entire file a second time.
       */
      sort?: { enabled?: boolean }
      /**
       * The inverted index is what queries hit. The result list reads `title`
       * and `url`, not the stored document body, so `content` does not need to
       * be kept again under `docs`.
       */
      store?: { exclude?: string[] }
    },
  ) => { staticGET: () => Promise<Response> }
}

interface ZbSearchModule {
  create: (options: { schema: Record<string, string> }) => unknown
  load: (db: unknown, raw: unknown) => void
  search: (db: unknown, query: { term: string; limit?: number }) => Promise<{ hits?: unknown[] }>
}

const server = await createServer({
  root: appRoot,
  configFile: join(appRoot, 'vite.config.ts'),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'warn',
})

try {
  const [sourceModule, searchModule, indexModule] = (await Promise.all([
    server.ssrLoadModule('/src/lib/source.ts'),
    server.ssrLoadModule('fumadocs-core/search/server'),
    server.ssrLoadModule('/src/lib/search-index.ts'),
  ])) as [SourceModule, SearchModule, IndexModule]

  const records = await indexModule.toSearchIndex(sourceModule.source.getPages())
  const search = searchModule.createSearchAPI('simple', {
    indexes: records,
    sort: { enabled: false },
    store: { exclude: ['content'] },
  })

  const response = await search.staticGET()
  const body = await response.text()

  await mkdir(dirname(outFile), { recursive: true })
  await writeFile(outFile, body, 'utf8')

  // The export is only useful if the same client loader can query it. A
  // snapshot that drops `sorting` or `content` and then fails to load would
  // ship a file the search box cannot open.
  // fumadocs-core depends on zbsearch; this app does not, so Vite's SSR loader
  // cannot see it. Resolve it the way Node resolves that package's imports.
  const requireFromFumadocs = createRequire(
    realpathSync(fileURLToPath(new URL('../../node_modules/fumadocs-core/package.json', import.meta.url))),
  )
  // `pathToFileURL`, not the bare path: Node's ESM loader only accepts a URL, and
  // a Windows path (`D:\...`) reads as the scheme `d:` and is rejected. A POSIX
  // absolute path happens to work, which is why CI never saw this.
  const zb = (await import(pathToFileURL(requireFromFumadocs.resolve('zbsearch')).href)) as ZbSearchModule
  // Same dummy schema the browser uses (`useStaticSearch` → `create({ schema: { _: 'string' } })`).
  // `load` replaces it with the snapshot.
  const db = zb.create({ schema: { _: 'string' } })
  zb.load(db, JSON.parse(body) as unknown)
  const probe = await zb.search(db, { term: 'architecture', limit: 5 })
  if (!probe.hits?.length) {
    throw new Error('[search-index] probe query "architecture" returned no hits')
  }

  // Byte length, not `body.length`: the corpus is largely Chinese, so the
  // character count understates the download by roughly 3x and the number
  // would not match what the browser actually transfers.
  const bytes = Buffer.byteLength(body, 'utf8')
  console.log(
    `[search-index] ${records.length} records -> ${outFile} (${(bytes / 1048576).toFixed(1)} MB)`,
  )
} finally {
  await server.close()
}
