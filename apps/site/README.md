# @lucent/site

Documentation site and landing page for Lucent and Luminous.

TanStack Start SPA, prerendered to static output in `dist/client/`. Served from
GitHub Pages at `https://<owner>.github.io/Lucent/`, and embeddable in a Tauri shell.

## Commands

```bash
pnpm dev            # http://localhost:3300
pnpm sync:docs      # copy documentation from the source repositories
pnpm verify:docs    # check that every source page reached the site
pnpm build          # prerender + search index + .nojekyll/404.html
pnpm typecheck
pnpm ci:docs        # sync, verify, build
```

`pnpm build` runs three stages, in order:

1. `scripts/build-prerender-pages.ts` (as `prebuild`) lists every documentation
   route from the content tree;
2. `vite build` compiles MDX and prerenders every route to `<route>/index.html`;
3. `scripts/build-search-index.ts` and `scripts/finalize-export.ts` write the
   search index, `.nojekyll` and `404.html`.

## Where content comes from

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

## Deployment prefix

The site is served under `/Lucent/`. That prefix appears in three places that must
stay identical:

- `base` in `vite.config.ts`;
- `BASE_PATH` in `src/lib/sites.ts`;
- the search index URL built from it.

Internal links stay prefix-free: the router and Vite's `base` add it.

Markdown links copied from the source repositories name `.md` files. Routes do
not. `scripts/rewrite-doc-links.ts` rewrites those hrefs to `/docs/...` while
the MDX compiles, and only when the target is a file under `content/docs`.

## Search

Search runs entirely in the browser. The build emits one JSON index to
`dist/client/api/search.json`; the client downloads it once on first use and
searches locally. There is no search endpoint, because a static host cannot
answer query parameters.

## Constraints

- **Static output only.** No `createServerFn`, no Nitro, no SSR: the Tauri shell
  cannot run a server, and the same bundle serves the web.
- **`src/routes/**.tsx` conventions are TanStack Router's.** A `$` in a filename is
  a splat segment.
- `source.config.ts` sets `fallbackLanguage: 'plaintext'` for code blocks. The
  synced documents use language identifiers shiki does not ship, and an unknown
  one fails the entire build rather than the block.
