import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fumadocsMdx } from 'fumadocs-mdx/vite'

/**
 * The prerender list is generated, and generating it means loading this config
 * (`scripts/build/prerender.ts` starts a Vite server to read the content
 * source). A static `import` of the JSON would therefore be a bootstrap cycle:
 * on a clean checkout the file does not exist, the import fails, and the script
 * that would create it can never run — which is how CI lost the Site build.
 *
 * Reading it conditionally keeps `prebuild` working from a clean tree. The
 * fallback is an empty list, and it is only ever seen by the generator itself:
 * `vite build` always runs after `prebuild` has written the real file. A run
 * that somehow shipped the empty list is caught downstream — `site.yml`'s
 * "Check output shape" step fails when fewer than 100 documentation pages were
 * emitted, so this cannot pass silently.
 */
function loadPrerenderPages(): { path: string }[] {
  const file = join(
    dirname(fileURLToPath(import.meta.url)),
    'scripts/generated/prerender-pages.json',
  )
  if (!existsSync(file)) {
    return []
  }
  return JSON.parse(readFileSync(file, 'utf8')) as { path: string }[]
}

const prerenderPages = loadPrerenderPages()

/**
 * One React for the whole site build.
 *
 * `pnpm-workspace.yaml` public-hoists `*radix*` so a broken peer-suffixed
 * symlink on Windows still resolves. The hoist can only point at one peer
 * variant, and the one that lands at the workspace root is admin's
 * `react@19.2.6`. Vite then resolves `@radix-ui/react-collapsible` (pulled in
 * by fumadocs, not a direct dependency of this app) to that copy. Its nested
 * `react` is 19.2.6, while this app and `react-dom` are 19.3.1. During
 * prerender, `renderToReadableStream` runs on 19.3.1 and Collapsible calls
 * `useState` on 19.2.6, whose dispatcher was never set — 597 pages log the
 * error and ship an empty `<!--$!-->` shell instead of failing the build.
 *
 * `dedupe` forces every `react` / `react-dom` import onto this app's copy.
 * `noExternal` is required as well: an externalized Radix package is loaded by
 * Node from the hoist, and Node never sees Vite's dedupe. Bundling those
 * packages lets the dedupe rewrite their imports.
 *
 * The counter fails the build. A green log with a hollow documentation section
 * is how this regressed last time.
 */
function singleReact(): Plugin {
  const flag = Symbol.for('lucent.single-react-prerender-guard')
  const globalState = globalThis as typeof globalThis & {
    [flag]?: { count: number }
  }
  if (!globalState[flag]) {
    const state = { count: 0 }
    globalState[flag] = state
    const original = console.error
    console.error = (...args: unknown[]) => {
      const text = args
        .map((arg) => {
          if (typeof arg === 'string') return arg
          if (arg instanceof Error) return `${arg.message}\n${arg.stack ?? ''}`
          return ''
        })
        .join('\n')
      if (text.includes('renderToReadableStream') && text.includes('useState')) state.count += 1
      original.apply(console, args)
    }
    process.once('beforeExit', () => {
      if (state.count > 0) {
        original.call(
          console,
          `[prerender] ${state.count} renderToReadableStream useState error(s); documentation HTML would be a client-only shell`,
        )
        process.exitCode = 1
      }
    })
  }

  return {
    name: 'lucent:single-react',
    enforce: 'post',
    config() {
      return {
        resolve: { dedupe: ['react', 'react-dom'] },
      }
    },
    configResolved(config) {
      const dedupe = new Set(config.resolve.dedupe ?? [])
      dedupe.add('react')
      dedupe.add('react-dom')
      config.resolve.dedupe = [...dedupe]

      const radix = /^@radix-ui\//
      const current = config.ssr.noExternal
      if (current === true) return
      const list = Array.isArray(current) ? [...current] : current ? [current] : []
      if (!list.some((item) => item instanceof RegExp && item.source === radix.source)) list.push(radix)
      config.ssr.noExternal = list
    },
  }
}

/**
 * The site is served from the root, in dev and in the build alike.
 *
 * Pages publishes this repository's artifact at the root of whatever domain is
 * bound to it, so `/assets/...` is where the files actually are. `base` only
 * rewrites generated URLs and never changes the output layout — a `/Lucent/`
 * prefix points one level too deep and 404s every stylesheet and script, while
 * the HTML itself still returns 200 and renders unstyled. That is a quieter
 * failure than a missing page, so the prefix must not come back without a
 * matching change to how the artifact is published.
 *
 * Must match `BASE_PATH` in `src/lib/sites.ts`, which is what runtime links and
 * the standalone API site are built with.
 */
const BASE_PATH = '/'

/**
 * Serve `index.html` for a directory URL under `public/`.
 *
 * Vite's dev server hands `public/` to a static file middleware that resolves
 * exact paths only, so `/compodoc/` 404s while `/compodoc/index.html` works. The
 * published site has no such gap — GitHub Pages serves the directory index — and
 * these two entries are written as `/compodoc/` and `/api-reference/` in the
 * sidebar. Without this, both links are dead in dev only.
 */
function publicDirectoryIndex(): Plugin {
  const publicDir = fileURLToPath(new URL('./public', import.meta.url))
  return {
    name: 'lucent:public-directory-index',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? ''
        if (url.endsWith('/')) {
          const relative = decodeURIComponent(url.split('?')[0] ?? '').replace(/^\/+/, '')
          if (existsSync(join(publicDir, relative, 'index.html'))) {
            req.url = `${url}index.html`
          }
        }
        next()
      })
    },
  }
}

export default defineConfig({
  base: BASE_PATH,
  ssr: {
    // See `singleReact`. In the user config so a plugin cannot drop it by
    // replacing `ssr` later. Radix must be bundled: externalized, Node loads
    // the workspace-hoisted copy peered with react 19.2.6.
    noExternal: [/^@radix-ui\//],
  },
  // 3300, not the scaffold's 3000: the monolith owns 3000 on this machine and
  // `pnpm dev` in a monorepo runs both. Ports are declared here rather than in
  // the npm script so `vite dev` and `vite preview` agree.
  server: { port: 3300 },
  /**
   * Dev only: pre-bundle the CommonJS React server entry that fumadocs reaches
   * for during client-side navigation.
   *
   * The docs route loader calls `serializePageTree()`, which turns page-tree
   * nodes — they carry React icons — into serializable output, and fumadocs does
   * that with a dynamic `import('react-dom/server.edge')`. On a direct page load
   * the loader runs during prerender, in Node, where a CommonJS file is fine.
   *
   * Clicking a sidebar link re-runs the loader **in the browser**. In a
   * production build Rollup bundles that CJS into ESM; in dev Vite serves the
   * file untouched, so its top-level `require` throws
   * `ReferenceError: require is not defined` and the page renders "Something
   * went wrong". Pre-bundling converts it to ESM once, up front.
   *
   * Both specifiers are listed because fumadocs imports the package once by its
   * bare name and once by the `.edge` subpath.
   */
  optimizeDeps: {
    include: ['react-dom/server', 'react-dom/server.edge'],
  },
  resolve: {
    // One React. The hoisted Radix copy peers with 19.2.6; this app is 19.3.1.
    dedupe: ['react', 'react-dom'],
    tsconfigPaths: true,
    /**
     * Point the vendored UI's API module at the static implementation.
     *
     * The LightRAG components fetch the graph over HTTP. This site is a static
     * bundle with no server, so `lib/lightrag-static.ts` re-exports that module
     * unchanged and overrides only the endpoints that must not reach the
     * network. Aliasing the module — rather than editing the components — keeps
     * the vendored copies byte-identical to upstream, so a future upstream
     * change can be re-applied by copying again.
     *
     * This must be an alias rather than an axios adapter: `api/lightrag.ts`
     * builds its axios instance at module evaluation, so a later patch to
     * `axios.defaults` never applies, and nothing guarantees evaluation order
     * across the 37 modules that import it.
     */
    alias: {
      '@/api/lightrag': fileURLToPath(new URL('./src/lib/lightrag-static.ts', import.meta.url)),
    },
  },
  plugins: [
    singleReact(),
    // fumadocsMdx must run before tanstackStart: it compiles the MDX under
    // content/ into virtual modules that the Start build pipeline has to see
    // before it can prerender anything.
    fumadocsMdx(),
    tailwindcss(),
    tanstackStart({
      // Static output only: dist/client/ holds index.html plus assets/, which
      // GitHub Pages serves and the Tauri shell can embed. No nitro and no
      // SSR — Tauri does not support server-backed frontends.
      //
      // The docs live behind one catch-all route (`/docs/$`), and router
      // discovery deliberately skips dynamic segments — without the explicit
      // list every doc page would ship as an empty client-rendered shell.
      // `scripts/build/prerender.ts` writes it from the content tree
      // before this config is read.
      pages: prerenderPages,
      prerender: {
        enabled: true,
        // Crawling the rendered HTML would also walk into the copied compodoc
        // site: a few hundred static files that need no prerendering.
        crawlLinks: false,
      },
    }),
    viteReact(),
    publicDirectoryIndex(),
  ],
})
