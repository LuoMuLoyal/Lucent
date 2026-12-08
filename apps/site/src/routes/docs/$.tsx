import type { AnchorHTMLAttributes } from 'react'

import { createFileRoute, notFound } from '@tanstack/react-router'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import defaultMdxComponents from 'fumadocs-ui/mdx'
import { DocsLayout } from 'fumadocs-ui/layouts/notebook'
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/notebook/page'

import { useMDXComponents } from '@/components/mdx'
import { resolveDocHref } from '@/lib/docHref'
import { useNotebookOptions } from '@/lib/layout.shared'
import { source } from '@/lib/source'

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
 * separate static site under `/api/`, built by `scripts/build-api-docs.ts`.
 */
export const Route = createFileRoute('/docs/$')({
  loader: async ({ params }) => {
    const slugs = params._splat ? params._splat.split('/').filter(Boolean) : []
    const page = source.getPage(slugs)
    if (!page) throw notFound()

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
 * site under `/api/` (see `scripts/build-api-docs.ts`), so the loader has a
 * single source type and the branch — along with its import — is gone.
 *
 * The `a` component rewrites Markdown hrefs before they reach the router.
 * See `lib/docHref.ts`.
 */
function Content({ slugs }: { slugs: string[] }) {
  const page = source.getPage(slugs)
  if (!page) throw notFound()

  const MDX = page.data.body
  const Anchor = defaultMdxComponents.a

  return (
    <DocsPage toc={page.data.toc}>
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
