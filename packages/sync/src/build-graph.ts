/**
 * Regenerate the concept graph the docs site renders.
 *
 * ## What this reads
 *
 * Both repositories' `docs/` trees, discovered the same way the site sync
 * discovers them, so the graph and the published pages always cover the same
 * corpus. Each document contributes a node; relationships come from what the
 * document states (front-matter and prose links) plus the keyword similarity
 * `graph.ts` derives.
 *
 * ## Why the output is committed
 *
 * The site is a static bundle: it has no server to answer `/graphs`, so the
 * data has to exist at build time. Committing it also makes the graph
 * reviewable — a change in how two documents relate shows up as a diff, which
 * is the whole reason to keep it in the repository rather than generate it
 * during the build.
 *
 * Run with `pnpm --filter @lucent/sync graph`.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import { createContext, moduleDir } from './context.ts'
import { buildConceptGraph } from './graph.ts'
import type { GraphDocument, StructuralEdge } from './graph.ts'
import { readField, splitFrontmatter } from './page.ts'
import { buildSources } from './sources.ts'
import { walk } from './walk.ts'

/** Where the generated graph is written, relative to the site app. */
const OUTPUT = join('src', 'data', 'graph.json')

/** Markdown link targets between documents. */
const MD_LINK = /\[[^\]]*\]\(([^)\s]+\.md)\)/g

/** A module path mentioned in prose, e.g. `src/modules/assistant`. */
const MODULE_REF = /\bdocs\/([\w./-]+\.md)\b/g

/** Front-matter keys that name another document. */
const PATH_FIELDS = ['superseded_by', 'x-lucent-parent', 'x-luminous-parent']

/** Front-matter keys that list other documents. */
const LIST_FIELDS = ['x-lucent-depends-on']

/**
 * Document ids are site routes: `<source>/<path within docs>`, without `.md`.
 *
 * The site publishes `docs/` at `/docs/<source>/…`, so an id that matches the
 * route keeps the graph and the pages pointing at the same thing.
 */
function idFor(source: string, relPath: string): string {
  return `${source}/${relPath.replace(/\.md$/, '').replace(/\\/g, '/')}`
}

/**
 * Resolve a link or path field written inside `fromId` to a graph id.
 *
 * Values come in three shapes and all of them must work, because the corpus
 * uses all three: a bundle-rooted path (`/reference/x.md`), a path relative to
 * the file, and `../` forms that climb out of the directory.
 */
function resolveReference(fromId: string, value: string, source: string): string | null {
  const raw = value.replace(/^['"]|['"]$/g, '').trim()
  if (raw === '' || /^https?:/.test(raw) || raw.startsWith('#')) return null
  if (!raw.endsWith('.md')) return null

  // A bundle-rooted path is relative to that repository's docs/ root.
  if (raw.startsWith('/')) return `${source}/${raw.slice(1).replace(/\.md$/, '')}`

  const fromDirectory = fromId.slice(0, fromId.lastIndexOf('/'))
  const segments = fromDirectory.split('/')
  for (const part of raw.split('/')) {
    if (part === '.' || part === '') continue
    if (part === '..') segments.pop()
    else segments.push(part)
  }
  return segments.join('/').replace(/\.md$/, '')
}

/** One document plus everything the graph needs from it. */
interface ParsedDocument {
  document: GraphDocument
  edges: StructuralEdge[]
}

function parseDocument(source: string, filePath: string, docsRoot: string, raw: string): ParsedDocument {
  const relPath = relative(docsRoot, filePath).split('\\').join('/')
  const id = idFor(source, relPath)

  const { frontmatter, body } = splitFrontmatter(raw)
  const title = readField(frontmatter, 'title') ?? /^#\s+(.+?)\s*$/m.exec(body)?.[1] ?? relPath
  const description = readField(frontmatter, 'description')
  const type = readField(frontmatter, 'type') ?? 'reference'
  const status = readField(frontmatter, 'status') ?? 'stable'

  // The section is the first path segment after the source, which is what the
  // colour scheme distinguishes. Documents directly under docs/ get `root`.
  const section = relPath.includes('/') ? relPath.split('/')[0] : 'root'

  const edges: StructuralEdge[] = []
  const push = (target: string | null, type: string) => {
    if (target && target !== id) edges.push({ source: id, target, type })
  }

  for (const field of PATH_FIELDS) {
    const value = readField(frontmatter, field)
    if (value) push(resolveReference(id, value, source), field === 'superseded_by' ? 'supersedes' : 'parent')
  }

  for (const field of LIST_FIELDS) {
    const value = readField(frontmatter, field)
    if (!value) continue
    for (const entry of value.replace(/^\[|\]$/g, '').split(/[,\s]+/)) {
      if (entry.trim()) push(resolveReference(id, entry, source), 'depends-on')
    }
  }

  for (const match of body.matchAll(MD_LINK)) {
    push(resolveReference(id, match[1], source), 'link')
  }

  // A document may name another document by path in prose. Those references are
  // as real as a markdown link, just not clickable in the source.
  for (const match of body.matchAll(MODULE_REF)) {
    push(`${source}/${match[1].replace(/\.md$/, '')}`, 'link')
  }

  return {
    document: {
      id,
      type,
      section,
      title,
      description,
      status,
      filePath: `${source}/docs/${relPath}`,
      text: body,
    },
    edges,
  }
}

async function collectDocuments(ctx: ReturnType<typeof createContext>) {
  const documents: GraphDocument[] = []
  const structural: StructuralEdge[] = []

  for (const source of buildSources(ctx)) {
    const docsRoot = join(source.root, 'docs')
    if (!existsSync(docsRoot)) continue

    for (const filePath of await walk(docsRoot, true)) {
      if (!filePath.endsWith('.md')) continue
      // Editor state and other dotfiles are not part of the corpus.
      if (relative(docsRoot, filePath).split(/[\\/]/).some((part) => part.startsWith('.'))) continue

      const parsed = parseDocument(source.name, filePath, docsRoot, await readFile(filePath, 'utf8'))
      documents.push(parsed.document)
      structural.push(...parsed.edges)
    }
  }

  return { documents, structural }
}

const ctx = createContext(moduleDir(import.meta.url))
const { documents, structural } = await collectDocuments(ctx)
const graph = buildConceptGraph(documents, structural)

const outputPath = join(ctx.appRoot, OUTPUT)
await mkdir(dirname(outputPath), { recursive: true })
await writeFile(
  outputPath,
  `${JSON.stringify({ generatedAt: new Date().toISOString(), ...graph }, null, 2)}\n`,
  'utf8',
)

const byType = new Map<string, number>()
for (const edge of graph.edges) byType.set(edge.type, (byType.get(edge.type) ?? 0) + 1)

console.log(`graph: ${graph.nodes.length} nodes, ${graph.edges.length} edges -> ${outputPath}`)
for (const [type, count] of [...byType].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${type.padEnd(11)} ${count}`)
}
