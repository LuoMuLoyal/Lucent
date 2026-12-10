import { createFileRoute } from '@tanstack/react-router'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import { DocsLayout } from 'fumadocs-ui/layouts/notebook'
import { DocsPage } from 'fumadocs-ui/layouts/notebook/page'
import type { i18n as I18nInstance } from 'i18next'
import { I18nextProvider, useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'

import { useNotebookOptions } from '@/lib/layout.shared'
import { site } from '@/lib/sites'
import { siteI18n } from '@/site-i18n/instance'

/**
 * The documentation knowledge graph.
 *
 * ## Why the page tree is loaded here too
 *
 * The graph is a page of the documentation, not an island: it is reached from
 * the sidebar and there is a way back. That means it renders inside the same
 * `DocsLayout` as every other docs page, which needs the serialized page tree.
 * The loader is the same one `routes/docs/$.tsx` uses — same reason for reading
 * `source` directly instead of a server function (there is no server).
 *
 * The sidebar tree is the JSON `scripts/build/prerender.ts` writes from the
 * content source. Importing `source` here would pull every page's front-matter
 * and the per-page loader map just to paint the sidebar.
 *
 * ## Why the viewer is imported dynamically
 *
 * `sigma` touches `WebGL2RenderingContext` at **module evaluation time**, not
 * when a component renders. In the prerender process (plain Node, no DOM) that
 * identifier does not exist, so a static import throws before React ever runs —
 * and the prerender swallows the error, emitting a page with an empty `<body>`
 * instead of failing the build.
 *
 * A `mounted` flag is therefore not enough: by the time it is false, the module
 * graph has already been evaluated. The only fix that works is to keep sigma out
 * of the server module graph entirely, which is what `import()` inside an effect
 * does: during prerender the promise is never created, so the module is never
 * requested.
 */
type SerializedPageTree = Awaited<
  ReturnType<(typeof import('@/lib/source'))['source']['serializePageTree']>
>

export const Route = createFileRoute('/graph')({
  loader: async () => {
    const pageTree = await import('../../scripts/generated/page-tree.json')
    return { pageTree: pageTree.default as SerializedPageTree }
  },
  component: GraphPage,
})

function GraphPage() {
  const data = useFumadocsLoader(Route.useLoaderData())

  return (
    <DocsLayout tree={data.pageTree} {...useNotebookOptions()}>
      <DocsPage
        toc={[]}
        full
        breadcrumb={{ enabled: false }}
        footer={{ enabled: false }}
        tableOfContent={{ enabled: false }}
        tableOfContentPopover={{ enabled: false }}
        className="!max-w-none !px-0 !py-0"
      >
        <GraphCanvas />
      </DocsPage>
    </DocsLayout>
  )
}

/**
 * The canvas fills the article area.
 *
 * `100dvh` rather than `100vh`: on a phone the browser chrome collapses as you
 * scroll, and `vh` would leave the bottom of the graph permanently under it.
 *
 * Below `md` the docs shell adds a 56px header (`--fd-header-height` in the
 * layout's mobile mode), so the height subtracts it. On desktop this layout
 * renders no header — the search box lives in the sidebar — and the full
 * viewport is correct.
 */
function GraphCanvas() {
  const { t } = useTranslation('site', { i18n: siteI18n })
  const [Viewer, setViewer] = useState<ComponentType | null>(null)
  const [viewerI18n, setViewerI18n] = useState<I18nInstance | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        // The viewer's strings come from react-i18next; without this import
        // every label falls back to its raw key (`graphPanel.search.placeholder`).
        // The site's own entry does not load it — only LightRAG's `main.tsx`
        // does — so the graph page initialises it itself.
        // The site root provides a separate i18next instance for its own
        // chrome. This viewer's `useTranslation()` must keep reading LightRAG's
        // default instance, so the provider below puts that instance back in
        // scope for the canvas only.
        const i18nMod = await import('@/i18n')
        if (!cancelled) setViewerI18n(i18nMod.default)

        // The viewer only fetches when a label is set: with an empty label it
        // deliberately shows an empty state (`useLightragGraph`). `*` is the
        // vendored convention for "the whole graph", so seeding it here is what
        // makes the page open on the full corpus instead of a blank canvas.
        const { useSettingsStore } = await import('@/stores/settings')
        useSettingsStore.getState().setQueryLabel('*')

        const mod = await import('@/features/GraphViewer')
        // Loading the viewer evaluates LightRAG's auth store, which writes
        // `document.title` to its own default, "LightRAG". This page is the
        // documentation site; the tab keeps the site name.
        if (typeof document !== 'undefined') document.title = site.product
        if (!cancelled) setViewer(() => mod.default)
      } catch (e: unknown) {
        if (!cancelled) setErr(String(e))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div
      className="h-[100dvh] overflow-hidden max-md:h-[calc(100dvh-3.5rem)]"
      style={{ minHeight: 480 }}
    >
      {err ? (
        <pre style={{ color: 'crimson', padding: 12, whiteSpace: 'pre-wrap' }}>{err}</pre>
      ) : Viewer && viewerI18n ? (
        <I18nextProvider i18n={viewerI18n}>
          <Viewer />
        </I18nextProvider>
      ) : (
        <p style={{ padding: 12 }}>{t('graph.loading')}</p>
      )}
    </div>
  )
}