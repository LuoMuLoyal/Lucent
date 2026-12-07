import { MarkdownAsync, MarkdownHooks, type Options } from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypePrettyCode from 'rehype-pretty-code'
import remarkGfm from 'remark-gfm'

import { fixRawHtml } from './youTubeEmbeds'

/**
 * Post body renderer.
 *
 * ## Why the async entries
 *
 * `rehype-pretty-code` is an **async** plugin — it loads Shiki's grammar and
 * theme on demand. `react-markdown`'s default export runs its plugin chain with
 * `runSync`, so handing it an async plugin throws during prerender and the page
 * ships as an empty shell. React-markdown therefore exports two async entries,
 * and this component picks the right one per environment:
 *
 * - on the server (prerender) `MarkdownAsync` awaits the chain and emits the
 *   finished HTML;
 * - in the browser `MarkdownHooks` resolves the chain in an effect, which keeps
 *   the first paint and then fills in.
 *
 * ## Why `rehype-pretty-code` and not a client highlighter
 *
 * Colours are computed at build time and baked in as one `<span>` per token
 * carrying `--shiki-light` / `--shiki-dark`. The theme switch is then pure CSS
 * (`styles.css`), with no highlighter script and no grammar download in the
 * browser. `rehype-raw` runs first so an authored `<iframe>` is part of the
 * tree; `rehype-pretty-code` only rewrites `pre > code`, so they do not overlap.
 */
const options: Options = {
  remarkPlugins: [remarkGfm],
  rehypePlugins: [
    rehypeRaw,
    [
      rehypePrettyCode,
      {
        theme: { light: 'github-light', dark: 'github-dark' },
        keepBackground: false,
      },
    ],
  ],
}

export function MarkdownBody({ markdown }: { markdown: string }) {
  const source = fixRawHtml(markdown)
  const Renderer = typeof document === 'undefined' ? MarkdownAsync : MarkdownHooks
  return <Renderer {...options}>{source}</Renderer>
}