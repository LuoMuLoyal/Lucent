import { createFileRoute } from '@tanstack/react-router'
import { createSearchAPI } from 'fumadocs-core/search/server'

import { source } from '@/lib/source'

/**
 * Search index export, evaluated at build time.
 *
 * ## Why `staticGET` and not `GET`
 *
 * `SearchAPI` exposes two handlers:
 *   - `GET(request)` reads the query string and searches on the spot — it needs
 *     a running server;
 *   - `staticGET()` takes no arguments and serializes the whole index to JSON.
 *
 * This site ships static output only (GitHub Pages, and a bundle the Tauri
 * shell can embed), so no process exists to interpret query parameters. The
 * prerender step therefore calls `staticGET()`, producing one fixed file.
 */
const search = createSearchAPI('advanced', {
  indexes: source.getPages().map((page) => ({
    // Generated API pages carry every field the prose pages do, but the union
    // widens `title` to optional; the search index requires a string.
    title: page.data.title ?? page.url,
    description: page.data.description,
    url: page.url,
    id: page.url,
    structuredData: page.data.structuredData,
  })),
})

export const Route = createFileRoute('/api/search/json')({
  server: {
    handlers: {
      GET: async () => search.staticGET(),
    },
  },
})
