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
 * `README.md` is a directory index for people browsing the repository. On the
 * site every such directory already has a landing page, and publishing both
 * puts two pages at one route. Per-directory indexes are handled separately:
 * `README.md` inside a module directory becomes a page named after the
 * directory.
 *
 * `index.md` is the Open Knowledge Format bundle root. At the **top** of a
 * source tree it *is* published: it is the section landing page, and it is the
 * maintained index — grouped links with one-line descriptions. Copying it to
 * `index.md` gives the route `/docs/<section>`, which is exactly where readers
 * look for "what is in here". Nested `index.md` files stay unpublished: they
 * would collide with a directory's own route, and nothing generates them today.
 */
export function isPublished(rel: string): boolean {
  if (rel === 'index.md') return true
  const base = rel.split('/').pop() ?? rel
  return base !== 'README.md' && base !== 'index.md'
}

/**
 * Map a source-relative path to its site path.
 *
 * Source repositories name a few files for repository readers — `TODO.md` sits
 * at the top of `docs/` in capitals because that is how it reads in a
 * directory listing. A URL is not a directory listing: routes are lowercase,
 * and mixed case yields links nobody types while case-sensitive hosts treat
 * `TODO` and `todo` as different pages.
 */
export function toSitePath(rel: string): string {
  return rel
    .split('/')
    .map((segment) => segment.toLowerCase())
    .join('/')
}
