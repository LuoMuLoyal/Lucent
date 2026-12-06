/**
 * The one place that decides what a source path becomes on the site.
 *
 * Both the sync and the gate call this. Keeping it in one module is the
 * point: if they each had their own copy, the gate could pass while the sync
 * wrote something else — the exact class of silent divergence the gate exists
 * to catch.
 */

/**
 * Paths that the site does not publish as pages.
 *
 * A directory's `README.md` is its landing page. On the site that role is taken
 * by `index.md`, so `toSitePath` maps one to the other — see below.
 *
 * The **top-level** `README.md` is the exception. It is the index for people
 * browsing the repository (where to put a document, how the six-way ruling
 * works); the section landing is the Open Knowledge Format bundle root
 * (`index.md`), and publishing both would put two pages at one route.
 *
 * Nested `index.md` files stay unpublished: they would collide with a
 * directory's own route, and nothing generates them today.
 */
export function isPublished(rel: string): boolean {
  if (rel === 'index.md') return true
  const base = rel.split('/').pop() ?? rel
  if (base === 'README.md') return rel !== 'README.md'
  return base !== 'index.md'
}

/**
 * Map a source-relative path to its site path.
 *
 * Source repositories name a few files for repository readers — `TODO.md` sits
 * at the top of `docs/` in capitals because that is how it reads in a
 * directory listing. A URL is not a directory listing: routes are lowercase,
 * and mixed case yields links nobody types while case-sensitive hosts treat
 * `TODO` and `todo` as different pages.
 *
 * `README.md` becomes that directory's `index.md`, which is the route the
 * directory occupies. Without this the ADR list — a `README.md` and nothing
 * else — had no page on the site at all, so the link to it from the section
 * index went nowhere.
 */
export function toSitePath(rel: string): string {
  const lowered = rel
    .split('/')
    .map((segment) => segment.toLowerCase())
    .join('/')

  return lowered.replace(/(^|\/)readme\.md$/, '$1index.md')
}
