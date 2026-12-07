# Blog author guide

How to write a post for `/blog/`. This is the only hand-written file under
`content/blog/`; every post folder next to it is content.

## Where a post lives

```
content/
├── authors.json                     # author profiles, keyed by author key
└── blog/
    └── 2026-12-07-post-slug/
        └── index.md                 # the post
```

The folder name is for humans — sorting, a readable file listing. The URL and
the publish date come from the frontmatter, not from the folder.

## Frontmatter

Every post is one `index.md` opening with a YAML block:

```yaml
---
title: 'Your post title' # required — the page's H1 and browser tab
slug: post-url-slug # required — becomes /blog/post-url-slug/
date: 2026-12-07 # required — YYYY-MM-DD, read as UTC
author: rinat-s # required — a key in content/authors.json
excerpt: 'One or two sentences.' # optional — index card, description, RSS
draft: true # optional — true keeps it out of production
tags: # optional
  - announcement
---
```

| Field     | Required | What it does                                                                                                             |
| --------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `title`   | yes      | Rendered as the H1. Do not repeat it as a `#` heading in the body                                                        |
| `slug`    | yes      | The permanent URL. Lowercase letters, digits, hyphens; 3–100 characters; not a reserved name (`rss`, `images`, `api`, …) |
| `date`    | yes      | `YYYY-MM-DD`, interpreted as UTC                                                                                         |
| `author`  | yes      | A key from `content/authors.json`                                                                                        |
| `excerpt` | no       | Index card text, the meta description, and the RSS item description                                                      |
| `draft`   | no       | `true` renders in `pnpm dev` and is dropped from a production build                                                      |
| `tags`    | no       | Shown on the post and on its index card                                                                                  |

The check is code, not a convention: `src/lib/blog/blogCollection.ts` reads
every post at build time and throws on a missing field, a malformed or reserved
slug, an author key that is not in `authors.json`, or two posts sharing a slug.
A broken post fails the build instead of shipping.

## Authors

Authors are one shared table, not a string per post:

```json
{
  "rinat-s": { "name": "Rinat S" },
  "jane-doe": { "name": "Jane Doe", "url": "https://example.com/jane" }
}
```

`name` is required. `url` is optional; when present the byline name becomes a
link. Adding an author is one entry here plus the key in a post's `author`.

## What Markdown supports

The body renders through `react-markdown` with GFM and raw HTML enabled
(`src/lib/content/MarkdownBody.tsx`), so:

- headings, lists, tables, task lists, strikethrough, autolinks;
- fenced code blocks, **syntax-highlighted at build time**: give the fence a
  language hint (` ```ts `, ` ```bash `, ` ```json ` …) and Shiki colours it,
  via `rehype-pretty-code`. Colours are baked into the HTML as one `<span>` per
  token carrying `--shiki-light` / `--shiki-dark`, so the theme toggle is pure
  CSS and the browser downloads no highlighter. An unknown language still
  renders — it falls back to plain text rather than failing the build;
- inline HTML, including `<iframe>`;
- YouTube embeds: write a plain `youtube.com/embed/...` iframe and
  `src/lib/content/youTubeEmbeds.ts` rewrites it to the cookieless
  `youtube-nocookie.com` host and adds `title` + `loading="lazy"` when missing.
  Write the nocookie URL yourself and the rewrite is a no-op.

### Images

There is no image pipeline. A post links an image like any other file, and the
image has to be reachable at that URL:

- put the file under `public/` and link its public path
  (`/blog/<slug>/<file>`), or
- link an absolute URL.

A relative `./images/<file>` does **not** resolve: the route that used to serve
a post's `images/` folder was deleted with the Astro content collection. If a
post needs pictures, add them under `public/` first.

### Tables and figures

Prose tables render with the site's own `.blog-post-content` styling. There is
no thumbnail/zoom behaviour — a linked image is just a link.

## Writing rules

1. **Do not repeat the title.** The frontmatter `title` is the H1; open the body
   with prose, not `# Same Title`.
2. **Pick a readable slug.** It is the permanent URL: `introducing-thinkrail`,
   not `post-1`.
3. **Write an excerpt.** Without one the index card and the feed item carry only
   the title and the date.
4. **Draft while writing.** `draft: true` renders locally and stays out of the
   production build.
5. **Preview locally.** `pnpm --filter @lucent/site dev` serves the blog at
   `http://localhost:3300/blog/`. `pnpm --filter @lucent/site build` shows the
   production output, drafts excluded.
6. **Keep images small.** They ship as committed — nothing optimizes them.

## What the build does

1. `src/lib/blog/blogCollection.ts` globs `content/blog/*/index.md` as raw text,
   splits the frontmatter, and validates it.
2. `scripts/build-prerender-pages.ts` asks `publishedPosts()` for the post list
   and writes each `/blog/<slug>/` into the prerender manifest, so the catch-all
   route renders real HTML rather than an empty shell.
3. During prerender, `MarkdownBody` runs `react-markdown`'s async entry with
   `rehype-pretty-code`, so the colour spans are in the HTML the deploy ships.
   It must be the async entry (`MarkdownAsync` on the server, `MarkdownHooks` in
   the browser): the plugin chain is async and the synchronous default throws,
   which ships an empty page rather than failing the build.
4. `scripts/build-static-files.ts` writes `/blog/rss.xml` from the same query.
5. `pnpm build` prerenders `/blog/` and every post; `site.yml` deploys the
   result.
