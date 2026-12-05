import { useState } from 'react'
import { SigmaContainer } from '@react-sigma/core'
import Graph from 'graphology'

/**
 * Minimal sigma instance: proves the library can mount in this site.
 *
 * This file must only ever be reached through a dynamic `import()` — it pulls
 * in `sigma`, which reads `WebGL2RenderingContext` at module evaluation time
 * and therefore cannot be evaluated during prerender.
 *
 * ## `allowInvalidContainer`
 *
 * Sigma measures its container on mount and throws when the measurement is
 * zero. That measurement is taken before the surrounding layout settles, so a
 * container whose height comes from a percentage chain reads as 0 on the first
 * frame and the page dies with "Container has no height".
 *
 * LightRAG ships the same flag, and its graph viewer is the reference
 * implementation this work follows. The flag does not make the graph render at
 * zero height — it lets sigma wait for the resize instead of throwing. The
 * parent still supplies a real height; that is what makes the canvas visible.
 *
 * ## Why the cast
 *
 * `allowInvalidContainer` is declared in `sigma`'s own `settings.d.ts`, but the
 * `SigmaOptions` type that `@react-sigma/core` re-exports is narrower and omits
 * it. Passing the object through `Partial<SigmaOptions>` therefore fails
 * typecheck even though the setting is real and read at runtime.
 */
export function GraphProbe() {
  const [graph] = useState(() => {
    const g = new Graph()
    g.addNode('a', { x: 0, y: 0, size: 10, label: 'a', color: '#4C7DF0' })
    g.addNode('b', { x: 1, y: 1, size: 10, label: 'b', color: '#8B5CF6' })
    g.addEdge('a', 'b', { size: 1, color: '#999' })
    return g
  })

  return (
    <SigmaContainer
      graph={graph}
      options={{ allowInvalidContainer: true } as never}
      style={{ width: '100%', height: '100%' }}
    />
  )
}
