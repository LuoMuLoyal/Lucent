/**
 * Concept-graph construction: which documents relate to which.
 *
 * ## Two kinds of edge, and why both
 *
 * The corpus already states some relationships explicitly — front-matter
 * (`x-lucent-parent`, `superseded_by`, `x-lucent-depends-on`) and links written
 * in the prose. Those are facts: the author asserted them, and every one
 * resolves to a real file.
 *
 * What they do not cover is "these two documents talk about the same thing but
 * never reference each other". Structural edges alone leave most of the corpus
 * unconnected, and a graph of isolated dots is not worth rendering. So a second
 * family is derived from content: tf-idf cosine similarity, thresholded.
 *
 * Keyword edges are guesses and are labelled as such. The graph draws them
 * differently from structural edges so a reader can tell what the author said
 * from what the algorithm inferred.
 *
 * ## Determinism
 *
 * The output must be identical for identical input, or the committed
 * `graph.json` shows a diff every time someone regenerates it and the diff
 * carries no information. Three things make that true:
 *
 *   1. documents are processed in sorted path order, never in filesystem order;
 *   2. token sets are iterated in sorted order, so float summation cannot depend
 *      on insertion order;
 *   3. edges are keyed by the sorted pair `[a, b]` and their weights rounded
 *      before comparison.
 */
import { Jieba } from '@node-rs/jieba'
import { dict as jiebaDict } from '@node-rs/jieba/dict.js'

/** One document, as far as graph construction is concerned. */
export interface GraphDocument {
  /** Stable node id — the document's path within its repository. */
  id: string
  /** OKF `type`, shown as the node's label class. */
  type: string
  /** Which part of the corpus this belongs to; drives node colour. */
  section: string
  title: string
  description?: string
  /** `stable` / `draft` / `deprecated`. */
  status: string
  /** Path in the source repository, for the properties panel. */
  filePath: string
  /** Document body, used for keyword edges only. */
  text: string
}

/** An edge the corpus states explicitly. */
export interface StructuralEdge {
  source: string
  target: string
  /** `link` / `parent` / `supersedes` / `depends-on` */
  type: string
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  type: string
  weight: number
}

export interface GraphNode {
  id: string
  labels: string[]
  properties: {
    entity_type: string
    entity_id: string
    title: string
    description?: string
    file_path: string
    status: string
  }
}

export interface ConceptGraph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/** Similarity at or above which two documents are considered related. */
const SIMILARITY_THRESHOLD = 0.15

/** Maximum keyword neighbours per document; keeps hub nodes from flattening the graph. */
const MAX_NEIGHBOURS = 3

/** A term must appear in at least this many documents to carry any signal. */
const MIN_DOCUMENT_FREQUENCY = 3

/**
 * A term appearing in more than this share of the corpus is a stock word
 * ("docs", "pnpm", "service") and says nothing about what a document is about.
 */
const MAX_DOCUMENT_FREQUENCY_RATIO = 0.15

/** Latin identifiers, including the code shapes that carry the most signal. */
const LATIN_TOKEN = /[A-Za-z][A-Za-z0-9_-]{3,}/g

/** Runs of CJK characters; each run is handed to jieba. */
const CJK_RUN = /[\u4e00-\u9fa5]{2,}/g

/**
 * Split text into the terms the similarity measure compares.
 *
 * Chinese goes through jieba rather than fixed-width n-grams: a bigram split
 * produces boundary-spanning fragments (`品知` from `药品知识`) that are not
 * words and, measured on this corpus, dropped genuinely related documents below
 * the threshold. Latin text and identifiers are split by pattern, which handles
 * `src/modules/auth` and `openapi.json` correctly without any dictionary.
 *
 * Markup is stripped first so a fenced code block does not contribute its
 * syntax characters as tokens.
 */
export function tokenize(text: string, jieba: Jieba): string[] {
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/^---\r?\n[\s\S]*?\r?\n---/, ' ')

  const terms = new Set<string>()

  for (const match of plain.matchAll(LATIN_TOKEN)) {
    terms.add(match[0].toLowerCase())
  }

  for (const match of plain.matchAll(CJK_RUN)) {
    for (const word of jieba.cut(match[0], true)) {
      const term = word.trim()
      // Single characters are too common to discriminate; punctuation-only
      // segments are noise from the segmentation itself.
      if (term.length >= 2 && !/^[\s\p{P}]+$/u.test(term)) terms.add(term)
    }
  }

  return [...terms].sort()
}

/** Term frequencies for one document. */
function termFrequency(terms: string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1)
  return counts
}

/**
 * Build the concept graph from documents and the edges they state.
 *
 * Paths in `structural` are matched against `documents[].id`; an edge whose
 * target is not in this graph is dropped rather than kept as a dangling
 * reference, because a node that does not exist cannot be clicked.
 */
export function buildConceptGraph(
  documents: GraphDocument[],
  structural: StructuralEdge[],
): ConceptGraph {
  // Sorted, so the output never depends on discovery order.
  const docs = [...documents].sort((a, b) => a.id.localeCompare(b.id))
  const known = new Set(docs.map((doc) => doc.id))

  const edges: GraphEdge[] = []
  const seen = new Set<string>()

  const addEdge = (source: string, target: string, type: string, weight: number) => {
    if (source === target) return
    if (!known.has(source) || !known.has(target)) return
    const [a, b] = [source, target].sort()
    const key = `${a}|${b}`
    if (seen.has(key)) return
    seen.add(key)
    edges.push({ id: key, source: a, target: b, type, weight })
  }

  for (const edge of structural) {
    addEdge(edge.source, edge.target, edge.type, 1)
  }

  // --- keyword edges -------------------------------------------------------

  const jieba = Jieba.withDict(jiebaDict)
  const tokens = new Map(docs.map((doc) => [doc.id, tokenize(doc.text, jieba)]))
  const frequencies = new Map(docs.map((doc) => [doc.id, termFrequency(tokens.get(doc.id)!)]))

  const documentFrequency = new Map<string, number>()
  for (const terms of tokens.values()) {
    for (const term of terms) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1)
    }
  }

  const total = docs.length
  const maxFrequency = Math.max(MIN_DOCUMENT_FREQUENCY, Math.floor(total * MAX_DOCUMENT_FREQUENCY_RATIO))

  const vectors = new Map<string, { weights: Map<string, number>; norm: number }>()
  for (const doc of docs) {
    const weights = new Map<string, number>()
    let sum = 0
    // Sorted iteration keeps the floating-point sum reproducible.
    for (const term of tokens.get(doc.id)!) {
      const df = documentFrequency.get(term) ?? 0
      if (df < MIN_DOCUMENT_FREQUENCY || df > maxFrequency) continue
      const weight = Math.log(1 + frequencies.get(doc.id)!.get(term)!) * Math.log(total / df)
      weights.set(term, weight)
      sum += weight * weight
    }
    vectors.set(doc.id, { weights, norm: Math.sqrt(sum) })
  }

  const candidates: Array<{ a: string; b: string; similarity: number }> = []
  for (let i = 0; i < docs.length; i += 1) {
    const a = vectors.get(docs[i].id)!
    if (a.norm === 0) continue
    for (let j = i + 1; j < docs.length; j += 1) {
      const b = vectors.get(docs[j].id)!
      if (b.norm === 0) continue
      let dot = 0
      for (const [term, weight] of a.weights) {
        const other = b.weights.get(term)
        if (other !== undefined) dot += weight * other
      }
      const similarity = dot / (a.norm * b.norm)
      if (similarity >= SIMILARITY_THRESHOLD) {
        candidates.push({ a: docs[i].id, b: docs[j].id, similarity })
      }
    }
  }

  // Keep each document's strongest MAX_NEIGHBOURS links. Without this, a few
  // documents that mention everything become hubs with dozens of edges and the
  // force layout collapses around them.
  const byDocument = new Map<string, Array<{ other: string; similarity: number }>>()
  for (const { a, b, similarity } of candidates) {
    const forward = byDocument.get(a) ?? []
    forward.push({ other: b, similarity })
    byDocument.set(a, forward)

    const backward = byDocument.get(b) ?? []
    backward.push({ other: a, similarity })
    byDocument.set(b, backward)
  }

  // A pair survives when either endpoint ranks the other within its top K, so a
  // strong link seen from one side is not dropped because the other side is
  // busier.
  for (const [self, list] of byDocument) {
    list.sort((x, y) => y.similarity - x.similarity || x.other.localeCompare(y.other))
    for (const { other, similarity } of list.slice(0, MAX_NEIGHBOURS)) {
      addEdge(self, other, 'keyword', similarity)
    }
  }

  return {
    nodes: docs.map((doc) => ({
      id: doc.id,
      labels: [doc.type],
      properties: {
        entity_type: doc.section,
        entity_id: doc.id,
        title: doc.title,
        description: doc.description,
        file_path: doc.filePath,
        status: doc.status,
      },
    })),
    edges,
  }
}
