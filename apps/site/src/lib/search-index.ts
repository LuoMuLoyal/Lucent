/**
 * Search index shape.
 *
 * ## Why `simple` and not `advanced`
 *
 * `advanced` indexes every heading and every paragraph as its own record — this
 * site produced ~52k records from 710 pages, serialized to 70 MB raw / 14 MB
 * gzipped. The browser has to download that file before the first query.
 *
 * `simple` indexes one record per page: the title, the description and the
 * page's prose. Search still finds the page and still ranks by relevance; it
 * no longer offers per-heading anchors, which is a real difference in behaviour
 * and the reason this is a deliberate choice rather than a default.
 *
 * The record shape is defined here, in one place, because both the build-time
 * exporter and the prerendered route construct it. Two copies would let the
 * index that ships differ from the index the app expects.
 */
import type { StructuredData } from 'fumadocs-core/mdx-plugins'

/** A page as the content loader exposes it. */
export interface IndexablePage {
  url: string
  data: {
    title?: string
    description?: string
    structuredData?: StructuredData | (() => Promise<StructuredData>)
  }
}

/**
 * Archive trees (`/docs/<collection>/archive/…`) are history. They are most of
 * the corpus by bytes and are not what the default search box is for, so they
 * stay out of the index the browser downloads.
 */
export function isArchivedDocUrl(url: string): boolean {
  return /\/docs\/[^/]+\/archive(?:\/|$)/.test(url)
}

/** A `simple`-mode search record. */
export interface SimpleSearchRecord {
  title: string
  description?: string
  url: string
  content: string
}

/**
 * Flatten a page's structured data into the single `content` string `simple`
 * mode expects.
 *
 * Headings are kept inline with their prose (`## Heading` then the paragraph):
 * the search engine sees the terms either way, and a reader scanning results
 * gets the section context that per-page indexing would otherwise lose.
 *
 * `structuredData` is a getter on lazily-loaded pages, so it is awaited when
 * it is a function.
 */
async function flattenContent(
  structured: StructuredData | (() => Promise<StructuredData>) | undefined,
): Promise<string> {
  if (!structured) return ''

  const data = typeof structured === 'function' ? await structured() : structured

  const parts: string[] = []
  // `contents` entries carry their heading in `heading`; fall back to the
  // heading list for pages where the two do not line up.
  for (const block of data.contents ?? []) {
    if (block.heading) parts.push(`## ${block.heading}`)
    if (block.content) parts.push(block.content)
  }

  return parts.join('\n\n')
}

/** Build the search records for a set of pages. Archive pages are omitted. */
export async function toSearchIndex(pages: IndexablePage[]): Promise<SimpleSearchRecord[]> {
  const indexed = pages.filter((page) => !isArchivedDocUrl(page.url))
  return Promise.all(
    indexed.map(async (page) => ({
      // Generated API pages widen `title` to optional; the index needs a string,
      // and the URL is a better fallback than an empty title.
      title: page.data.title ?? page.url,
      description: page.data.description,
      url: page.url,
      content: await flattenContent(page.data.structuredData),
    })),
  )
}
