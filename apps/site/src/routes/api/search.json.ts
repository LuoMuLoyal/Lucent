import { createFileRoute } from '@tanstack/react-router'
import { createSearchAPI } from 'fumadocs-core/search/server'

import { source } from '@/lib/source'
import { toSearchIndex } from '@/lib/search-index'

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
 *
 * The index shape lives in `src/lib/search-index.ts`, shared with the build
 * script so the two cannot drift.
 */
const search = createSearchAPI('simple', {
  // Passed as the `Dynamic` form of `indexes`: the records are async because a
  // lazily-loaded page exposes its structured data through a getter.
  indexes: () => toSearchIndex(source.getPages()),
})

export const Route = createFileRoute('/api/search/json')({
  server: {
    handlers: {
      GET: async () => search.staticGET(),
    },
  },
})
