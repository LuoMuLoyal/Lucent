/**
 * Materializes `src/routeTree.gen.ts` before `tsc --noEmit`.
 *
 * ## Why this is a step of its own
 *
 * The route tree is produced by TanStack's Vite plugin, which only runs when
 * Vite resolves the config. The generated file is gitignored, so a clean
 * checkout has no `routeTree.gen.ts` and `tsc` fails on the very first route
 * module: `Cannot find module './routeTree.gen'`, then every
 * `createFileRoute('/...')` call reports that its path is not assignable to
 * `undefined`. The errors point at routes, not at the missing file, which is
 * why this looked like a source bug rather than a build-order problem.
 *
 * ## Why a server instead of `vite build`
 *
 * Building works too and writes the same file, but it also bundles the app and
 * prerenders it — a type check should not depend on a full build, and the extra
 * work hides the real cost of the check. Loading the config through
 * `createServer` runs the plugin exactly far enough to emit the tree; nothing is
 * served and the server is closed immediately.
 */
import { createServer } from 'vite'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const server = await createServer({
  configFile: join(appRoot, 'vite.config.ts'),
  server: { middlewareMode: true },
})

await server.close()
