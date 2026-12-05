import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'

/**
 * Proof-of-concept for the docs knowledge graph.
 *
 * ## Why sigma is imported dynamically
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
  const [Canvas, setCanvas] = useState<ComponentType | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    void import('@/components/graph/probe')
      .then((mod) => setCanvas(() => mod.GraphProbe))
      .catch((e: unknown) => setErr(String(e)))
  }, [])

  return (
    <div style={{ padding: 24 }}>
      <h1>Documentation graph</h1>
      {/* A percentage height needs a resolved parent height, which this page
          does not have: the root layout is a flex column, so `height: 100%`
          collapses to 0 and Sigma refuses to start ("Container has no height").
          A viewport-relative floor keeps the canvas usable at any window size
          without depending on the ancestor chain. */}
      <div style={{ height: '70vh', minHeight: 480, border: '1px solid #ccc' }}>
        {err ? (
          <pre style={{ color: 'crimson', padding: 12, whiteSpace: 'pre-wrap' }}>{err}</pre>
        ) : Canvas ? (
          <Canvas />
        ) : (
          <p style={{ padding: 12 }}>Loading graph…</p>
        )}
      </div>
    </div>
  )
}
