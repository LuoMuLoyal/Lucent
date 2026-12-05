import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'

/**
 * The documentation knowledge graph.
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
export const Route = createFileRoute('/graph')({
  component: GraphPage,
})

function GraphPage() {
  const [Viewer, setViewer] = useState<ComponentType | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    void import('@/features/GraphViewer')
      .then((mod) => setViewer(() => mod.default))
      .catch((e: unknown) => setErr(String(e)))
  }, [])

  return (
    <div style={{ height: 'calc(100vh - 4rem)', minHeight: 560 }}>
      {err ? (
        <pre style={{ color: 'crimson', padding: 12, whiteSpace: 'pre-wrap' }}>{err}</pre>
      ) : Viewer ? (
        <Viewer />
      ) : (
        <p style={{ padding: 12 }}>Loading graph…</p>
      )}
    </div>
  )
}
