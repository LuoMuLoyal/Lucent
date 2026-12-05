import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createOpenAPI } from 'fumadocs-openapi/server'

/**
 * The OpenAPI document the API reference is generated from.
 *
 * It is a build artifact of `apps/monolith`: `pnpm export:openapi` writes it
 * from the controllers, so the reference can never disagree with the running
 * server. That also means it must be regenerated before building this site
 * whenever the API changes — the CI workflow does that by building the
 * monolith first.
 *
 * ## Server-only
 *
 * `fumadocs-openapi/server` imports `node:path`, and this module calls
 * `repoRoot()` at evaluation time, so neither can run in a browser. The module
 * is therefore reached only through a guarded dynamic import in
 * `src/lib/source.ts`: during prerender it is loaded in the build process, and
 * in the client bundle it is never evaluated.
 *
 * Reading the file (rather than importing it as JSON) keeps the 780 KB spec out
 * of the client bundle, which is the whole point of gating it.
 *
 * The path is derived from this module's own location, not from the process
 * working directory: the site builds either from the repository root or from
 * its own directory, and a relative path would silently resolve to a different
 * place in one of those cases.
 */
function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir
    const parent = dirname(dir)
    if (parent === dir) {
      throw new Error('Could not locate the repository root (pnpm-workspace.yaml) above apps/site.')
    }
    dir = parent
  }
}

const specPath = join(repoRoot(), 'docs', 'reference', 'generated', 'openapi.json')

if (!existsSync(specPath)) {
  throw new Error(
    `OpenAPI spec not found at ${specPath}.\n` +
      '  Generate it with `pnpm export:openapi` before building the site.',
  )
}

export const openapi = createOpenAPI({
  input: [specPath],
  // The spec is a build output; caching it across builds would serve a stale
  // reference after a contract change.
  disableCache: true,
})
