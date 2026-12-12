/**
 * Materializes the list of routes the prerender step must render.
 *
 * ## Why this file exists
 *
 * TanStack Start discovers prerender candidates from the router tree, but it
 * deliberately skips any route whose path contains `$` — a dynamic segment has
 * no single URL to render. That covers every blog post (`/blog/$slug`) and the
 * whole documentation catch-all (`/docs/$`). Without an explicit list each would
 * ship as a client-only route: the HTML would be an empty application shell and
 * the page would stop being indexable.
 *
 * ## Why it reads the modules instead of the filesystem
 *
 * The page list is not the file list. Documentation pages come from the
 * fumadocs content source (MDX compiled at build time), and the blog posts come
 * from `publishedPosts()`, which drops drafts in production and fails on a
 * duplicate slug. A directory walk would silently miss both.
 *
 * `vite` runs this through its module pipeline, so it loads the same modules the
 * app uses rather than a second, drifting copy.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const appRoot = join(here, '..', '..')
const outFile = join(here, '..', 'generated', 'prerender-pages.json')
const pageTreeFile = join(here, '..', 'generated', 'page-tree.json')

interface SourceModule {
  source: {
    getPages: () => { url: string }[]
    getPageTree: () => unknown
    serializePageTree: (tree: unknown) => Promise<unknown>
  }
}

interface BlogModule {
  publishedPosts: () => { data: { slug: string } }[]
  postPath: (post: { data: { slug: string } }) => string
}

const server = await createServer({
  root: appRoot,
  configFile: join(appRoot, 'vite.config.ts'),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})

try {
  const [{ source }, blog] = (await Promise.all([
    server.ssrLoadModule('/src/lib/source.ts'),
    server.ssrLoadModule('/src/lib/blog/blogCollection.ts'),
  ])) as [SourceModule, BlogModule]

  const pageTreeJson = `${JSON.stringify(await source.serializePageTree(source.getPageTree()))}\n`
  await mkdir(dirname(pageTreeFile), { recursive: true })
  await writeFile(pageTreeFile, pageTreeJson, 'utf8')
  console.log(
    `[prerender-pages] page tree -> ${pageTreeFile} (${(Buffer.byteLength(pageTreeJson) / 1024).toFixed(0)} KB)`,
  )

  const docPages = source.getPages().map((page) => page.url)
  const postPages = blog.publishedPosts().map((post) => blog.postPath(post))

  const staticPages = [
    '/',
    '/blog/',
    '/extensions/',
    '/personal/',
    '/personal/album/',
    '/write/',
    '/note/',
    '/thread/',
  ]

  const pages = [...docPages, ...postPages, ...staticPages]
    .map((path) => ({ path }))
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