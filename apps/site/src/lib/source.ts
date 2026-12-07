import { loader } from 'fumadocs-core/source'
import { pageSchema } from 'fumadocs-core/source/schema'
import { defineDocs } from 'fumadocs-mdx/macro'

import { titleFromFile } from './docTitle'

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
 * Not here. The API reference is a separate static site under `/api/`, built by
 * `scripts/build-api-docs.ts` with `@fumadocs/openapi-standalone`. It used to be
 * virtual pages from `openapi.staticSource()` registered in this loader, but
 * that made the loader server-only: the client had no API pages, so a sidebar
 * click ran the loader in the browser, `getPage()` returned undefined, and the
 * page rendered "Something went wrong" while its prerendered HTML was correct.
 *
 * Keeping it out of this loader is what makes the docs app fully static — the
 * only remaining source is MDX on disk, readable on both sides.
 */
const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    // A file with no title used to fail the whole MDX compile, so one author
    // note (`DOCS.md`) took the documentation site down. The filename fills in.
    schema: ({ path }) =>
      pageSchema.extend({
        title: pageSchema.shape.title.optional().transform((value) => {
          const trimmed = value?.trim()
          return trimmed ? trimmed : titleFromFile(path)
        }),
      }),
  },
})

export const source = loader({
  baseUrl: '/docs',
  source: docs.toFumadocsSource(),
})

export { docs }
