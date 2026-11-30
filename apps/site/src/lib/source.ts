import { loader } from 'fumadocs-core/source'
import { defineDocs } from 'fumadocs-mdx/macro'

/**
 * Documentation content source.
 *
 * ## `dir` versus `baseUrl`
 *
 * `defineDocs` reads `content/docs/` and compiles its MDX at build time.
 * The loader's `baseUrl` is the public path of those pages, excluding the
 * deployment prefix.
 *
 * `baseUrl` is a bare `/docs`: the full address `/Lucent/docs/...` is produced
 * by Vite's `base` when rendering. Adding the prefix here would yield a double
 * prefix (`LucentLucent/docs`) and every link would 404.
 *
 * ## When `content/docs/` gets repopulated
 *
 * `packages/sync` rewrites the directory wholesale on every `sync:docs`,
 * pulling in this repository's own docs plus those of the sibling Luminous
 * checkout. Hand-written pages come from `content/nav/`.
 *
 * Do not edit `content/docs/{lucent,luminous}` by hand — the next sync wipes it.
 */
const docs = defineDocs({
  dir: 'content/docs',
})

export const source = loader({
  baseUrl: '/docs',
  source: docs.toFumadocsSource(),
})

export { docs }
