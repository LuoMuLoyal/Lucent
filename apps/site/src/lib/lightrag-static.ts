/**
 * The graph viewer's data source for a static site.
 *
 * ## Why this module exists
 *
 * The vendored LightRAG UI fetches everything over HTTP: the graph from
 * `/graphs`, the label lists from `/graph/label/*`, health from `/health`, and
 * edits via `POST /graph/entity/edit`. This site is a prerendered static
 * bundle — there is no server to answer any of it.
 *
 * Rather than editing the dozens of components that call those endpoints, this
 * module is wired in as the `@/api/lightrag` module itself (see the alias in
 * `vite.config.ts`). It re-exports the real module unchanged and overrides only
 * the six functions that must not reach the network. Every component keeps
 * calling exactly what it called upstream.
 *
 * ## Why an alias and not an axios adapter
 *
 * `api/lightrag.ts` builds its axios instance with `axios.create()` at module
 * evaluation, which copies the default adapter at that moment. Patching
 * `axios.defaults` afterwards therefore has no effect, and with 37 modules
 * importing that file there is no way to guarantee which one evaluates first.
 * Replacing the module has no such ordering dependency.
 *
 * ## Reads are served, writes are refused
 *
 * Reading is what the page does; it works offline from the graph file the build
 * writes (`scripts/build/graph-layout.ts`). That file is the committed corpus
 * plus precomputed coordinates, and it is imported only when a graph query
 * actually runs — not as part of the viewer chunk. Writing has no meaning
 * without a server, so the write paths surface a message instead of pretending
 * to succeed — a silent success would leave the UI showing an edit that did
 * not happen.
 */
import { toast } from 'sonner'

import type {
  DocActionResponse,
  EntityUpdateResponse,
  LightragEdgeType,
  LightragGraphType,
  LightragNodeType,
  LightragStatus,
} from '../api/lightrag'

// Everything the vendored UI imports, unchanged. The overrides below are
// declared after this, and an explicit export wins over a star re-export.
export * from '../api/lightrag'

interface StoredGraph {
  generatedAt: string
  nodes: Array<{
    id: string
    labels: string[]
    /** Precomputed by `scripts/build/graph-layout.ts`. Absent only if layout failed. */
    x?: number
    y?: number
    properties: {
      entity_type: string
      entity_id: string
      title: string
      description?: string
      file_path: string
      status: string
    }
  }>
  edges: Array<{
    id: string
    source: string
    target: string
    type: string
    weight: number
  }>
}

interface LoadedGraph {
  stored: StoredGraph
  /** Ids that carry at least one edge; used to prefer connected nodes when trimming. */
  connected: Set<string>
}

let loading: Promise<LoadedGraph> | undefined

/**
 * The corpus, on first use.
 *
 * A static import put `graph.json` inside the GraphViewer chunk (~1.2 MB). The
 * dynamic import is its own file, fetched when the viewer actually queries.
 */
function loadGraph(): Promise<LoadedGraph> {
  loading ??= import('../../scripts/generated/graph-data.json').then((mod) => {
    const stored = mod.default as StoredGraph
    const connected = new Set<string>()
    for (const edge of stored.edges) {
      connected.add(edge.source)
      connected.add(edge.target)
    }
    return { stored, connected }
  })
  return loading
}

function toNode(node: StoredGraph['nodes'][number]): LightragNodeType {
  return {
    id: node.id,
    // The viewer joins `labels` into the text painted next to the node, so this
    // array must hold exactly what a reader should see. The OKF type is not
    // part of that: it is already encoded in the node's colour and is available
    // in the properties panel as `entity_type`.
    labels: [node.properties.title],
    properties: {
      entity_id: node.properties.entity_id,
      entity_type: node.properties.entity_type,
      description: node.properties.title,
      file_path: node.properties.file_path,
      status: node.properties.status,
      // Build-time ForceAtlas2 coordinates. The viewer paints these directly
      // and does not re-run the layout before the first frame.
      ...(Number.isFinite(node.x) && Number.isFinite(node.y) ? { x: node.x, y: node.y } : {}),
    },
  }
}

function toEdge(edge: StoredGraph['edges'][number]): LightragEdgeType {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    type: edge.type,
    properties: {
      weight: edge.weight,
      // Keyword edges are inferred; structural ones are asserted by the corpus.
      // The viewer styles them differently from this flag.
      inferred: edge.type === 'keyword',
    },
  }
}

/**
 * The graph, optionally narrowed to a neighbourhood.
 *
 * `label` empty or `*` means the whole corpus. The asterisk is not an invention
 * here: the vendored label picker sends `*` to request everything, and the
 * viewer never fetches at all when the label is empty (it shows an empty state
 * instead). Both spellings are therefore accepted.
 *
 * Otherwise the label is a node id and the result is a breadth-first slice of
 * `maxDepth` hops around it, capped at `maxNodes` — the same shape the viewer
 * expects from `/graphs`, used for the initial view and for "expand node".
 */
export const queryGraphs = async (
  label: string,
  maxDepth: number,
  maxNodes: number,
): Promise<LightragGraphType> => {
  const { stored, connected } = await loadGraph()
  const wantsEverything = label.trim() === '' || label.trim() === '*'

  if (wantsEverything) {
    // Trim the full graph if it exceeds the requested cap, keeping connected
    // nodes first: dropping them would leave a field of isolated dots.
    if (stored.nodes.length <= maxNodes) {
      return { nodes: stored.nodes.map(toNode), edges: stored.edges.map(toEdge) }
    }
    const ordered = [...stored.nodes].sort((a, b) => {
      const aConnected = connected.has(a.id) ? 0 : 1
      const bConnected = connected.has(b.id) ? 0 : 1
      return aConnected - bConnected || a.id.localeCompare(b.id)
    })
    const kept = new Set(ordered.slice(0, maxNodes).map((node) => node.id))
    return {
      nodes: ordered.filter((node) => kept.has(node.id)).map(toNode),
      edges: stored.edges.filter((edge) => kept.has(edge.source) && kept.has(edge.target)).map(toEdge),
    }
  }

  const adjacency = new Map<string, string[]>()
  for (const edge of stored.edges) {
    adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target])
    adjacency.set(edge.target, [...(adjacency.get(edge.target) ?? []), edge.source])
  }

  const byId = new Map(stored.nodes.map((node) => [node.id, node]))
  const visited = new Set<string>([label])
  let frontier = [label]
  for (let depth = 0; depth < maxDepth && visited.size < maxNodes; depth += 1) {
    const next: string[] = []
    for (const id of frontier) {
      for (const neighbour of adjacency.get(id) ?? []) {
        if (visited.has(neighbour) || visited.size >= maxNodes) continue
        visited.add(neighbour)
        next.push(neighbour)
      }
    }
    frontier = next
  }

  return {
    nodes: [...visited]
      .map((id) => byId.get(id))
      .filter((node): node is StoredGraph['nodes'][number] => node !== undefined)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(toNode),
    edges: stored.edges
      .filter((edge) => visited.has(edge.source) && visited.has(edge.target))
      .map(toEdge),
  }
}

/** The label picker's initial suggestions: document titles, most connected first. */
export const getPopularLabels = async (limit: number = 20): Promise<string[]> => {
  const { stored } = await loadGraph()
  const degree = new Map<string, number>()
  for (const edge of stored.edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1)
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1)
  }
  return [...stored.nodes]
    .sort((a, b) => {
      const byDegree = (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0)
      return byDegree !== 0 ? byDegree : a.id.localeCompare(b.id)
    })
    .slice(0, limit)
    .map((node) => node.id)
}

/** The label picker's search: case-insensitive match on the node id. */
export const searchLabels = async (query: string, limit: number = 20): Promise<string[]> => {
  const { stored } = await loadGraph()
  const needle = query.trim().toLowerCase()
  if (needle === '') return []
  return stored.nodes
    .filter((node) => node.id.toLowerCase().includes(needle))
    .slice(0, limit)
    .map((node) => node.id)
}

/**
 * Health, answered locally.
 *
 * The vendored settings panel and the status indicator both probe this. A
 * static site has no backend to report on, so it reports itself as healthy with
 * an empty configuration rather than failing: a red "disconnected" badge on
 * every page would suggest something is broken, and nothing is.
 */
export const checkHealth = async (): Promise<
  LightragStatus | { status: 'error'; message: string }
> => ({
  status: 'healthy',
  working_directory: '',
  input_directory: '',
  configuration: {
    llm_binding: 'none',
    llm_binding_host: '',
    llm_model: 'none',
    embedding_binding: 'none',
    embedding_binding_host: '',
    embedding_model: 'none',
  } as unknown as LightragStatus['configuration'],
  update_status: {},
  core_version: undefined,
  api_version: undefined,
  pipeline_busy: false,
  webui_title: undefined,
  webui_description: undefined,
})

/** Notifies that an action needs a backend this build does not have. */
function refuse(action: string): never {
  const message = `This documentation site is a static build — ${action} needs the LightRAG server.`
  toast(message)
  throw new Error(message)
}

export const updateEntity = async (
  _entityName: string,
  _updatedData: Record<string, unknown>,
  _allowRename: boolean = false,
  _allowMerge: boolean = false,
): Promise<EntityUpdateResponse> => refuse('editing a node')

export const updateRelation = async (
  _sourceEntity: string,
  _targetEntity: string,
  _updatedData: Record<string, unknown>,
): Promise<DocActionResponse> => refuse('editing a relationship')

// Re-exported only so the type surface stays complete for consumers that import
// these alongside the functions above.
export type { DocActionResponse, EntityUpdateResponse, LightragGraphType }
