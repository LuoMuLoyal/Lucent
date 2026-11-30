/**
 * Site-wide constants — the single source of truth. Do not scatter these
 * across pages.
 */

/**
 * Deployment prefix. Must match `base` in `vite.config.ts` character for
 * character; see the comment there for why the two are coupled.
 */
export const BASE_PATH = '/Lucent/'

export const site = {
  product: 'Luminous',
  /** Documentation lives under this path (without BASE_PATH). */
  docsPath: '/docs',
  github: 'https://github.com/LuoMuLoyal/Luminous',
  releases: 'https://github.com/LuoMuLoyal/Luminous/releases',
} as const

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
