import type { AnchorHTMLAttributes } from 'react'

import { createFileRoute, notFound } from '@tanstack/react-router'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import defaultMdxComponents from 'fumadocs-ui/mdx'
import { DocsLayout } from 'fumadocs-ui/layouts/notebook'
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/notebook/page'

import type { TOCItemType } from 'fumadocs-core/toc'

import { useMDXComponents } from '@/components/mdx'
import { resolveDocHref } from '@/lib/docHref'
import { useNotebookOptions } from '@/lib/layout.shared'

/**
 * The documentation source, loaded on demand.
 *
 * `src/lib/source.ts` is an async fumadocs collection: this module carries the
 * page tree and a map of per-page loaders, and each page's compiled MDX is its
 * own chunk. A top-level `import { source }` would still pull the tree into the
 * entry; the dynamic import below fetches it only when a documentation page is
 * opened. `/graph` does not import it at all — it reads the page tree JSON
 * written by `scripts/build/prerender.ts`.
 *
 * The cache exists because `Content` needs the same value synchronously during
 * render. That is safe: a route's loader always runs before its component, so by
 * the time `loadedSource()` is called the module is resident.
 */
/* A holder object rather than a module-level `let`: the bundler rejects an
 * assignment to a top-level binding that it also treats as a module reference,
 * and a property write sidesteps that rule. */
const cache: { module?: Awaited<typeof import('@/lib/source')> } = {}

/**
 * Table-of-contents items carry React nodes (`title`), so they cannot ride in
 * the loader result — TanStack serializes that and rejects the element symbol.
 * The loader fills this map; the component reads it. The loader always runs
 * first, on the server and again in the browser before paint.
 */
const tocCache = new Map<string, TOCItemType[]>()

async function loadSource() {
  cache.module ??= await import('@/lib/source')
  return cache.module.source
}

function loadedSource() {
  if (!cache.module) {
    throw new Error('the documentation source was not loaded by the route loader')
  }
  return cache.module.source
}

/**
 * Documentation page route.
 *
 * ## Why there is no `createServerFn` here
 *
 * The official TanStack Start example uses `createServerFn` to serialize the
 * page tree for the client. That requires building a server entry point. This
 * site produces nothing but static output (`dist/client/` is consumed by Pages
 * and by the Tauri shell), so there is no server to call. The `loader` reads
 * `source` directly: during prerender it runs in the build process and emits
 * static HTML; on client-side navigation it runs in the browser.
 *
 * ## One kind of page
 *
 * Every page here is MDX. The API reference is not part of this route — it is a
 * separate static site under `/api/`, built by `scripts/build/api.ts`.
 */
export const Route = createFileRoute('/docs/$')({
  loader: async ({ params }) => {
    const slugs = params._splat ? params._splat.split('/').filter(Boolean) : []
    const source = await loadSource()
    const page = source.getPage(slugs)
    if (!page) throw notFound()

    // An async page's `body` suspends until its chunk has loaded, and `toc`
    // lives on that chunk rather than on the page-tree entry. Prerender turns
    // the suspension into an empty `<!--$!-->` shell and still exits 0, so the
    // loader must finish the load before React renders. `load()` is memoized;
    // the component's `body` then renders synchronously.
    const loaded = await page.data.load()
    tocCache.set(slugs.join('/'), loaded.toc)

    return {
      slugs,
      // The page's own front-matter title reaches `head` through the loader.
      // Without it every documentation page shared the root title, so a tab,
      // a bookmark and a search result all said the same thing.
      title: page.data.title,
      pageTree: await source.serializePageTree(source.getPageTree()),
    }
  },
  head: ({ loaderData }) =>
    loaderData ? { meta: [{ title: `${loaderData.title} — Luminous` }] } : {},
  component: Page,
})

function Page() {
  const data = useFumadocsLoader(Route.useLoaderData())

  return (
    <DocsLayout tree={data.pageTree} {...useNotebookOptions()}>
      <Content slugs={data.slugs} />
    </DocsLayout>
  )
}

/**
 * Every page under `content/docs/` is MDX.
 *
 * This used to branch on `page.type === 'openapi'` for the virtual API reference
 * that `openapi.staticSource()` produced. That reference is now a separate static
 * site under `/api/` (see `scripts/build/api.ts`), so the loader has a
 * single source type and the branch — along with its import — is gone.
 *
 * The `a` component rewrites Markdown hrefs before they reach the router.
 * See `lib/docHref.ts`.
 */
function Content({ slugs }: { slugs: string[] }) {
  const source = loadedSource()
  const page = source.getPage(slugs)
  if (!page) throw notFound()

  const MDX = page.data.body
  const Anchor = defaultMdxComponents.a

  return (
    <DocsPage toc={tocCache.get(slugs.join('/')) ?? []}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDX
          components={useMDXComponents({
            a: ({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
              <Anchor
                {...props}
                href={typeof href === 'string' ? resolveDocHref(source, page, href) : href}
              />
            ),
          })}
        />
      </DocsBody>
    </DocsPage>
  )
}
