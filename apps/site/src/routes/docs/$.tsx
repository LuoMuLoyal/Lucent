import { createFileRoute, notFound } from '@tanstack/react-router'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page'

import { useMDXComponents } from '@/components/mdx'
import { OpenAPIPage } from '@/components/openapi-page'
import { baseOptions } from '@/lib/layout.shared'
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
 * ## Two kinds of page
 *
 * Prose pages come from MDX and render through `DocsBody`. API reference pages
 * are virtual — generated from the OpenAPI spec at build time — and render
 * through `OpenAPIPage`. They are distinguished by the `_openapi` marker that
 * the generator attaches to its page data.
 */
export const Route = createFileRoute('/docs/$')({
  loader: async ({ params }) => {
    const slugs = params._splat ? params._splat.split('/').filter(Boolean) : []
    const page = source.getPage(slugs)
    if (!page) throw notFound()

    return {
      slugs,
      pageTree: await source.serializePageTree(source.getPageTree()),
    }
  },
  component: Page,
})

function Page() {
  const data = useFumadocsLoader(Route.useLoaderData())

  return (
    <DocsLayout tree={data.pageTree} {...baseOptions()}>
      <Content slugs={data.slugs} />
    </DocsLayout>
  )
}

function Content({ slugs }: { slugs: string[] }) {
  const page = source.getPage(slugs)
  if (!page) throw notFound()

  // `type` is the discriminant the loader sets on generated pages; checking it
  // narrows the page data union so the OpenAPI-only fields are in scope.
  if (page.type === 'openapi') {
    const props = page.data.getOpenAPIPageProps()
    return (
      <DocsPage toc={page.data.toc} full={page.data.full}>
        <DocsTitle>{page.data.title}</DocsTitle>
        <DocsDescription>{page.data.description}</DocsDescription>
        <DocsBody>
          <OpenAPIPage {...props} />
        </DocsBody>
      </DocsPage>
    )
  }

  const MDX = page.data.body

  return (
    <DocsPage toc={page.data.toc}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDX components={useMDXComponents()} />
      </DocsBody>
    </DocsPage>
  )
}
