/**
 * Precompute a stable ForceAtlas2 layout for the documentation graph.
 *
 * The viewer used to hash each node into a random-looking point and then run
 * ForceAtlas2 in a worker before the first frame meant anything. The graph is
 * a fixed corpus (459 nodes), so the same relaxation can happen once, here,
 * and the page paints those coordinates immediately. The in-browser layout
 * controls still work; they are just not on the critical path.
 *
 * The committed `src/data/graph.json` stays the corpus. This file adds `x` and
 * `y` and is what the client loads. Regenerating it is deterministic: nodes
 * and edges are inserted in sorted id order, the initial ring is a function of
 * that order, and the iteration count is fixed.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import Graph from 'graphology'
import forceAtlas2 from 'graphology-layout-forceatlas2'

const here = dirname(fileURLToPath(import.meta.url))
const appRoot = join(here, '..', '..')
const sourceFile = join(appRoot, 'src', 'data', 'graph.json')
const outFile = join(here, '..', 'generated', 'graph-data.json')

/** Enough for this corpus to stop looking like a ring; not a live animation. */
const ITERATIONS = 300

interface GraphFile {
  generatedAt: string
  nodes: Array<{ id: string; x?: number; y?: number }>
  edges: Array<{ id: string; source: string; target: string }>
}

const stored = JSON.parse(await readFile(sourceFile, 'utf8')) as GraphFile
const graph = new Graph({ type: 'undirected', multi: false })

const nodes = [...stored.nodes].sort((a, b) => a.id.localeCompare(b.id))
const count = nodes.length
nodes.forEach((node, index) => {
  const angle = (2 * Math.PI * index) / Math.max(count, 1)
  graph.addNode(node.id, { x: Math.cos(angle), y: Math.sin(angle) })
})

const edges = [...stored.edges].sort((a, b) => a.id.localeCompare(b.id))
for (const edge of edges) {
  if (edge.source === edge.target) continue
  if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue
  if (graph.hasUndirectedEdge(edge.source, edge.target)) continue
  graph.addUndirectedEdge(edge.source, edge.target)
}

forceAtlas2.assign(graph, {
  iterations: ITERATIONS,
  settings: forceAtlas2.inferSettings(graph.order),
})

const positions = new Map<string, { x: number; y: number }>()
graph.forEachNode((id, attrs) => {
  const x = Number(attrs.x)
  const y = Number(attrs.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
  positions.set(id, { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 })
})

const laidOut = {
  ...stored,
  layout: { algorithm: 'forceatlas2', iterations: ITERATIONS },
  nodes: stored.nodes.map((node) => {
    const position = positions.get(node.id)
    return position ? { ...node, x: position.x, y: position.y } : node
  }),
}

await mkdir(dirname(outFile), { recursive: true })
await writeFile(outFile, `${JSON.stringify(laidOut)}\n`, 'utf8')

const missing = stored.nodes.length - positions.size
console.log(
  `[graph-layout] ${positions.size}/${stored.nodes.length} nodes, ${ITERATIONS} iterations -> ${outFile}` +
    (missing > 0 ? ` (${missing} without a finite position)` : ''),
)
