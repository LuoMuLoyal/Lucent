import { loader, multiple } from 'fumadocs-core/source'
import { defineDocs } from 'fumadocs-mdx/macro'

import { openapi } from './openapi'

/**
 * Documentation content source.
 *
 * ## `dir` versus `baseUrl`
 *
 * `defineDocs` reads `content/docs/` and compiles its MDX at build time. The
 * loader's `baseUrl` is the public path of those pages, excluding the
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
 *
 * ## API reference
 *
 * `api/**` pages are virtual: they exist only at build time, generated from
 * the OpenAPI spec rather than written as MDX. They are registered here so the
 * router, the sidebar and the search index treat them like any other page.
 */
const docs = defineDocs({
  dir: 'content/docs',
})

export const source = loader({
  baseUrl: '/docs',
  source: multiple({
    docs: docs.toFumadocsSource(),
    // `baseDir` decides the path prefix the generated pages hang under. Without
    // it every operation would land at /docs/<operationName>, mixed in with the
    // prose pages; with it they get their own section.
    openapi: await openapi.staticSource({ baseDir: 'api' }),
  }),
  plugins: [openapi.loaderPlugin()],
})

export { docs }
