# @lucent/site

Documentation site and landing page for Lucent and Luminous.

TanStack Start SPA, prerendered to static output in `dist/client/`. Served from
GitHub Pages at the root of `https://lumi.devluo.com`, and embeddable in a Tauri shell.

The landing, blog and promo pages use an IDE-shaped shell. Canonical origin is
`https://lumi.devluo.com`. Contact links are `mailto:luomuloyal@outlook.com`.

## Commands

```bash
pnpm dev            # http://localhost:3300
pnpm sync:docs      # copy documentation from the source repositories
pnpm verify:docs    # check that every source page reached the site
pnpm build          # prerender + search index + feeds + .nojekyll/404.html
pnpm typecheck
pnpm ci:docs        # sync, verify, build
```

`pnpm build` runs these stages, in order:

1. `prebuild`: `scripts/build/prerender.ts` lists every route the prerender
   must render (documentation pages, blog posts, the static pages), then
   `scripts/generate/routes.ts` writes `src/routeTree.gen.ts`;
2. `vite build` compiles MDX and prerenders every route to `<route>/index.html`;
3. `scripts/build/api.ts` emits the OpenAPI reference under `api-reference/`;
4. `scripts/build/search.ts` and `scripts/build/rss.ts` write the
   search index and `blog/rss.xml`;
5. `scripts/build/export.ts` writes `.nojekyll` and `404.html`.

`pnpm typecheck` runs the same two generators first (`pretypecheck`), because
`tsc` needs the route tree to exist and to name every route.

## Where content comes from

### Documentation

`content/docs/` is generated. It is rebuilt from scratch on every `sync:docs`
by `packages/sync`, which reads:

| Source                                    | Publication path                        |
| ----------------------------------------- | --------------------------------------- |
| `<repo>/docs/**` (this repository)        | `content/docs/lucent/**`                |
| `<repo>/plans/*.md`                       | `content/docs/lucent/plans/`            |
| `apps/monolith/src/modules/<m>/README.md` | `content/docs/lucent/modules/<m>.md`    |
| `../Luminous/docs/**`                     | `content/docs/luminous/**`              |
| `../Luminous/plans/*.md`                  | `content/docs/luminous/plans/`          |
| `../Luminous/lib/features/<f>/README.md`  | `content/docs/luminous/features/<f>.md` |

Nothing in that table is a hand-written mapping: `packages/sync` discovers the
sources from the directory tree, and `verify:docs` compares the source tree
against the synced tree so a missing page fails the gate.

Do not edit `content/docs/{lucent,luminous}` — the next sync deletes it.

The only hand-written content is:

- `content/nav/` — section landing pages and `meta.json`, copied over the synced
  tree last;
- `content/docs/index.mdx`, `content/docs/getting-started.mdx` — top-level pages.

A page without front-matter `title` is not an error: the filename fills it in
(`index.md` takes its folder name). See `src/lib/docTitle.ts`.

### Blog

`content/blog/<date>-<slug>/index.md`, hand-written, read by
`src/lib/blog/blogCollection.ts` and rendered with `react-markdown`. The
authoring contract — frontmatter fields, slug rules, what Markdown supports,
how the build picks a post up — is `content/blog/BLOG.md`. There are no posts
in the repository today; that guide is the whole of the blog.

Code blocks are highlighted at build time by `rehype-pretty-code` with the
`github-light` / `github-dark` pair, so the theme toggle is CSS only and no
highlighter reaches the browser. It runs through `react-markdown`'s **async**
entry: the plugin chain is async and the synchronous default throws during
prerender, which ships an empty page instead of failing the build.

### Extensions

`/extensions/` is a static introduction to the three ways Luminous is
extended: official plugins, MCP connectors and skills. They are enabled or
added inside the app against the Lucent API, so there is no public catalog to
list and no build step: the page links to `/docs/build-an-extension/` and
`/docs/extension-reference/`, which carry the actual contract.

## Landing reveal

`/` sets `swarm` on `IdeShell`; no other route does. On the client, and only
when `prefers-reduced-motion` is not set, `src/lib/client/swarmCursors.ts`
mounts a pointer-events-none, `aria-hidden` layer over the editor's scroll
content. As each section enters view, fake collaborators type the heading
character by character, drag ruler guides, draw a selection frame with live
dimensions, and trace a pen underline and callout. A section's boxed block and
remaining copy stay hidden until the frame drag finishes, so nothing shows up
before its cursor has finished drawing it. Sections not reached yet keep their
layout space but stay transparent until their build begins. After a build
finishes, a small swarm orbits the mouse pointer for a few seconds when it
rests over the editor.

The layer is anchored to scroll content, so shapes move with their sections.
It is progressive enhancement only: the markup hides nothing before the module
runs, every reveal uses Web Animations with a natural final state, cleanup
cancels motion and restores wrapped text nodes, and `prefers-reduced-motion`
skips the mount entirely. Styles live in `src/styles/swarm.css`.

## Deployment prefix

The site is served from the root. That value appears in three places that must
stay identical:

- `base` in `vite.config.ts`;
- `BASE_PATH` in `src/lib/sites.ts`;
- the search index URL built from it.

Internal links stay prefix-free: the router and Vite's `base` add it.

## Search

Search runs entirely in the browser. The build emits one JSON index to
`dist/client/api/search.json`; the client downloads it once on first use and
searches locally. There is no search endpoint, because a static host cannot
answer query parameters. Pages under `docs/<collection>/archive/` are not in
that file. The export keeps the inverted index and drops the unused sorting
copy and the stored body text.

## Constraints

- **Static output only.** No `createServerFn`, no Nitro, no SSR: the Tauri shell
  cannot run a server, and the same bundle serves the web. This is why the blog
  feed and the extension catalog are build scripts rather than route handlers:
  a `GET` handler never runs during a static prerender.
- **`src/routes/**.tsx` conventions are TanStack Router's.** A `$` in a filename is
  a splat segment; `rss[.]xml.ts` escapes a literal dot.
- **`src/routeTree.gen.ts` is generated** by `scripts/generate/routes.ts` and is
  gitignored. Run it after adding, renaming or deleting a route.
- `source.config.ts` sets `fallbackLanguage: 'plaintext'` for code blocks. The
  synced documents use language identifiers shiki does not ship, and an unknown
  one fails the entire build rather than the block.
- **The test suite is `bun:test`.** LightRAG's API and graph tests run under
  Bun 1.5 via `pnpm --filter @lucent/site test:lightrag`; the remaining site
  component tests under `src/` are not yet green.

## Third-party code

The graph viewer is a modified copy of the LightRAG web UI. Its copyright
notice and MIT license are in `licenses/lightrag-webui-LICENSE`.
