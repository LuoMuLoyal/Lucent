/**
 * Builds the API reference as a standalone static site under `dist/client/api/`.
 *
 * ## Why the standalone package
 *
 * `fumadocs-openapi` offers three ways to supply the spec to a page
 * (`staticSource()` payloads, `preloaded` props, `loadDocument`), and none of
 * them covers a site that has no server *and* is navigated client-side. The
 * generated pages rendered correctly when opened directly — the loader ran at
 * build time and inlined the document — and threw on every sidebar click, where
 * the loader runs in the browser and the spec is not reachable.
 *
 * `@fumadocs/openapi-standalone` sidesteps the whole problem by rendering its own
 * HTML with Fumadocs UI: the spec is read once, here, at build time. The output
 * has no runtime dependency on the docs app, so there is nothing to hydrate
 * wrongly. It also groups by tag on its own — 27 sections for the current
 * contract — which is the layout we wanted.
 *
 * The cost is that it is a *separate* app: its own sidebar, its own search, no
 * shared state with the docs pages. That matches how `compodoc` is already
 * published (`public/compodoc`), so it is not a new kind of thing in this repo.
 *
 * ## Ordering
 *
 * It must run **after** `vite build`: Vite clears `dist/client`, so writing the
 * API site before it would delete it again.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { BASE_PATH } from '../src/lib/sites.ts'

const run = promisify(execFile)

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(appRoot, '..', '..')

const spec = join(repoRoot, 'docs', 'reference', 'generated', 'openapi.json')
if (!existsSync(spec)) {
  throw new Error(
    `OpenAPI spec not found at ${spec}.\n` +
      '  Generate it with `pnpm export:openapi` before building the site.',
  )
}

// The prefix comes from `src/lib/sites.ts` so it cannot drift from Vite's
// `base`: the standalone output writes absolute URLs into its own assets and
// sidebar, and a mismatch makes every one of them 404.
//
// `api-reference`, not `api`: `/api/` already belongs to this app — the search
// index is served from `/api/search.json` and `routes/api/search.json.ts` claims
// that path. Two applications cannot share it.
const baseUrl = `${BASE_PATH.replace(/\/$/, '')}/api-reference`
const out = join(appRoot, 'dist', 'client', 'api-reference')

// Run the installed CLI directly. `npx openapi-standalone` resolves the *bin
// name* against the registry when it is not on PATH, and the registry package is
// `@fumadocs/openapi-standalone` — npx then fails with a 404 for the unscoped
// name. Pointing at the file avoids that lookup entirely.
const cli = join(
  appRoot,
  'node_modules',
  '@fumadocs',
  'openapi-standalone',
  'dist',
  'cli.js',
)
if (!existsSync(cli)) {
  throw new Error(
    `@fumadocs/openapi-standalone is not installed (${cli} missing).\n` +
      '  Run `pnpm install` in the repository root.',
  )
}

await run(
  process.execPath,
  [cli, 'build', spec, '-o', out, '--base-url', baseUrl],
  { cwd: appRoot },
)

console.log(`[api-docs] ${spec} -> ${out} (base ${baseUrl})`)
