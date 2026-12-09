/**
 * Emits the two documents that are static files rather than pages: the blog
 * feed and the extension catalog.
 *
 * ## Why these are scripts and not routes
 *
 * TanStack Start prerenders HTML routes; it does not run a route handler during a
 * static build. The same reasoning that put the search index in
 * `build-search-index.ts` applies here: a `GET` handler would ship nothing at
 * all, because there is no process to answer for it.
 *
 * The content comes from the same modules the pages use — `publishedPosts()` for
 * the feed, `loadExtensionCatalog()` for the catalog — so the file and the page
 * cannot disagree.
 *
 * Run after `vite build`, because the output directory must already exist.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createServer } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const appRoot = join(here, '..')
const outDir = join(appRoot, 'dist', 'client')

interface PostMeta {
  data: { title: string; date: Date; excerpt?: string }
}

interface BlogModule {
  publishedPosts: () => PostMeta[]
  postPath: (post: PostMeta) => string
}

interface CatalogModule {
  loadExtensionCatalog: () => Promise<{ catalog: unknown }>
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function feed(posts: PostMeta[], pathOf: (post: PostMeta) => string, origin: string): string {
  const title = 'Luminous Blog'
  const description = 'Updates, tutorials, and insights from the Luminous team.'
  const items = posts
    .map((post) => {
      const link = `${origin}${pathOf(post)}`
      return [
        '    <item>',
        `      <title>${escapeXml(post.data.title)}</title>`,
        ...(post.data.excerpt
          ? [`      <description>${escapeXml(post.data.excerpt)}</description>`]
          : []),
        `      <pubDate>${post.data.date.toUTCString()}</pubDate>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        '    </item>',
      ].join('\n')
    })
    .join('\n')

  const latest = posts[0]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${title}</title>`,
    `    <description>${description}</description>`,
    `    <link>${origin}/blog/</link>`,
    `    <atom:link href="${origin}/blog/rss.xml" rel="self" type="application/rss+xml" />`,
    `    <image><url>${origin}/apple-touch-icon.png</url><title>${title}</title><link>${origin}</link></image>`,
    ...(latest ? [`    <lastBuildDate>${latest.data.date.toUTCString()}</lastBuildDate>`] : []),
    items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
}

const server = await createServer({
  root: appRoot,
  configFile: join(appRoot, 'vite.config.ts'),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})

try {
  const [blog, extensions, sites] = (await Promise.all([
    server.ssrLoadModule('/src/lib/blog/blogCollection.ts'),
    server.ssrLoadModule('/src/lib/extensions/extensionCatalogSource.ts'),
    server.ssrLoadModule('/src/lib/sites.ts'),
  ])) as [BlogModule, CatalogModule, { site: { origin: string } }]

  const posts = blog.publishedPosts()

  await mkdir(join(outDir, 'blog'), { recursive: true })
  await writeFile(join(outDir, 'blog', 'rss.xml'), feed(posts, blog.postPath, sites.site.origin), 'utf8')

  const { catalog } = await extensions.loadExtensionCatalog()
  await mkdir(join(outDir, 'extensions'), { recursive: true })
  await writeFile(
    join(outDir, 'extensions', 'catalog.json'),
    `${JSON.stringify(catalog, null, 2)}\n`,
    'utf8',
  )

  console.log(`[static-files] blog/rss.xml (${posts.length} items), extensions/catalog.json`)
} finally {
  await server.close()
}