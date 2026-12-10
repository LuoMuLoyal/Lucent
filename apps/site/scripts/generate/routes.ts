/**
 * Regenerates `src/routeTree.gen.ts`.
 *
 * ## Why this is a script and not the plugin
 *
 * TanStack Start regenerates the route tree inside the Vite dev server and the
 * build, but the file is a committed artifact: `tsc` needs it to exist and to
 * name every route before the first `vite build` of a clean checkout. Without
 * the regeneration step a new route compiles only after someone happens to run
 * the dev server, which is exactly the sort of ordering a CI machine gets wrong.
 *
 * The generator is the same package the plugin uses, driven directly so the
 * output matches what the plugin would write.
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Generator, getConfig } from '@tanstack/router-generator'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..', '..')

const config = getConfig(
  {
    target: 'react',
    routesDirectory: join(root, 'src', 'routes'),
    generatedRouteTree: join(root, 'src', 'routeTree.gen.ts'),
    quoteStyle: 'single',
    semicolons: false,
    // The site is prerendered route by route; splitting only adds chunks.
  },
  root,
)

const generator = new Generator({ config, root })
await generator.run()
console.log('[routes] regenerated src/routeTree.gen.ts')