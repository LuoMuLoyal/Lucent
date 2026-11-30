import { createFileRoute, notFound } from '@tanstack/react-router'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page'

import { useMDXComponents } from '@/components/mdx'
import { baseOptions } from '@/lib/layout.shared'
import { docs, source } from '@/lib/source'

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
 */
export const Route = createFileRoute('/docs/$')({
  loader: async ({ params }) => {
    const slugs = params._splat ? params._splat.split('/').filter(Boolean) : []
    const page = source.getPage(slugs)
    if (!page) throw notFound()

    return {
      path: page.path,
      pageTree: await source.serializePageTree(source.getPageTree()),
    }
  },
  component: Page,
})

function Page() {
  const data = useFumadocsLoader(Route.useLoaderData())

  return (
    <DocsLayout tree={data.pageTree} {...baseOptions()}>
      <Content path={data.path} />
    </DocsLayout>
  )
}

function Content({ path }: { path: string }) {
  // `defineDocs` builds an eager collection by default: the compiled MDX sits
  // on `body` and the table of contents on `toc`, with no async `load()` step.
  // Passing `async: true` to `defineDocs` would switch to lazy entries that
  // expose `load()` instead — do not mix the two shapes.
  const page = docs.getPage(path)
  if (!page) throw notFound()

  const MDX = page.body

  return (
    <DocsPage toc={page.toc}>
      <DocsTitle>{page.title}</DocsTitle>
      <DocsDescription>{page.description}</DocsDescription>
      <DocsBody>
        <MDX components={useMDXComponents()} />
      </DocsBody>
    </DocsPage>
  )
}
