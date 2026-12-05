import { loader, multiple } from 'fumadocs-core/source'
import { defineDocs } from 'fumadocs-mdx/macro'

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
 *
 * ## Why the OpenAPI source is loaded behind a guard
 *
 * `src/lib/openapi.ts` reads the spec from disk and `fumadocs-openapi/server`
 * imports `node:path`. Neither survives in a browser bundle, and this module is
 * reachable from every route. A static import therefore pulled Node stubs into
 * the client chunk, where `repoRoot()` threw `fileURLToPath is not a function`
 * **at module evaluation** — breaking hydration on every page of the site, not
 * just the API reference.
 *
 * `import.meta.env.SSR` is folded to a constant by Vite: true in the prerender
 * process, false in the client bundle. The client branch still registers the
 * `openapi` key (with no pages) so the page-type union matches on both sides and
 * the docs route keeps its OpenAPI narrowing.
 */
const docs = defineDocs({
  dir: 'content/docs',
})

type OpenAPIStatic = Awaited<
  ReturnType<(typeof import('./openapi'))['openapi']['staticSource']>
>

const openapiModule = import.meta.env.SSR ? await import('./openapi') : undefined

const openapiSource = openapiModule
  ? await openapiModule.openapi.staticSource({ baseDir: 'api' })
  : ({ files: [] } as unknown as OpenAPIStatic)

export const source = loader({
  baseUrl: '/docs',
  source: multiple({
    docs: docs.toFumadocsSource(),
    openapi: openapiSource,
  }),
  plugins: openapiModule ? [openapiModule.openapi.loaderPlugin()] : [],
})

export { docs }
