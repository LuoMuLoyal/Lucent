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
 * site every such directory already has a hand-written landing page under
 * `content/nav/`, and publishing both puts two pages at one route.
 *
 * `index.md` is the Open Knowledge Format bundle root: it holds `okf_version`
 * and the progressive-disclosure listing an agent reads before opening a
 * concept. It is metadata for the corpus, not a page for readers, and it maps
 * to the same route as the section landing page. It reaches agents as a raw
 * file under `public/okf/` instead — see `llms.ts`.
 */
export function isPublished(rel: string): boolean {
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
