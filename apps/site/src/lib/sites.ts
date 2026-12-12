/**
 * Site-wide constants — the single source of truth. Do not scatter these
 * across pages.
 */

/**
 * Deployment prefix — the site is served from the root.
 *
 * Pages publishes this repository's artifact at the root of whatever domain is
 * bound to it, so every asset and route sits one level above what a project
 * page URL (`<owner>.github.io/<repo>/`) would suggest.
 *
 * `base` only rewrites generated URLs, never the output layout: the build
 * always writes `dist/assets/`. A `/Lucent/` prefix therefore asks for
 * `/Lucent/assets/...`, which no deployment of this artifact can produce. The
 * HTML itself still returns 200 — it just renders with no stylesheet and no
 * scripts, which is a much quieter failure than a missing page.
 *
 * The prefix belongs back only if the site is ever served under a subpath, and
 * that is a change to how the artifact is published, not to this constant
 * alone.
 *
 * A plain constant, deliberately. An earlier version read Vite's `BASE_URL` so
 * dev and the build could differ, but `scripts/build/api.ts` imports this
 * module from **plain Node**, where `import.meta.env` does not exist, so the
 * two would silently disagree. One constant, no fallback, nothing to get wrong.
 *
 * Must match `BASE_PATH` in `vite.config.ts`.
 */
export const BASE_PATH = '/'

export const site = {
  /**
   * The site covers two products, so the title names both. Either one alone is
   * wrong: `Lucent` would hide that roughly half the pages document the client,
   * and `Luminous` would do the same in reverse. The `x` reads as a pairing
   * rather than a product called "Luminous x Lucent".
   */
  product: 'Luminous x Lucent',
  /** Documentation lives under this path (without BASE_PATH). */
  docsPath: '/docs',
  /** Canonical origin. Every og:url and canonical href is this plus a path. */
  origin: 'https://lumi.devluo.com',
  /** Public contact. There is no community chat; mail links point here. */
  email: 'luomuloyal@outlook.com',
  /** Owner profile — personal contact points here, not a single product repo. */
  githubProfile: 'https://github.com/LuoMuLoyal',
  github: 'https://github.com/LuoMuLoyal/Luminous',
  /** Backend and this website. */
  lucent: 'https://github.com/LuoMuLoyal/Lucent',
  releases: 'https://github.com/LuoMuLoyal/Luminous/releases',
  /**
   * The app in the browser. GitHub Pages until a domain is bound; swap this
   * string and leave the call sites alone.
   */
  web: 'https://luomuloyal.github.io/Luminous/',
} as const

/**
 * Social preview image.
 *
 * Served from the `assets` repository through jsDelivr, so the site repository
 * carries no binaries and the card is shared by every route that has one.
 *
 * The ref is `main` on purpose. A pinned commit would go stale on every asset
 * change, and the card is not content a page links into — it is the same image
 * for the whole site, so "whatever `main` has now" is the correct answer. Note
 * that jsDelivr caches a branch ref for hours: after replacing the file the old
 * card can keep appearing until the cache expires.
 */
export const socialPreviewImage =
  'https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/og/og.png'

/**
 * Build an absolute path for places the router does not manage.
 *
 * In-app navigation belongs to `<Link>`, which is already aware of `base`.
 * Use this only for `fetch()` targets, `<img src>` and canonical/og:url
 * values that must be absolute.
 */
export function withBase(path: string): string {
  const prefix = BASE_PATH.replace(/\/$/, '')
  const suffix = path.startsWith('/') ? path : `/${path}`
  return `${prefix}${suffix}`
}
