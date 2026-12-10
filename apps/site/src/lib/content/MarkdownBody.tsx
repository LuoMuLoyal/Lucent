import type { ComponentProps } from 'react'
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
/**
 * Devlog screenshots are remote WebPs. Width and height are the file's pixel
 * size, so the layout reserves the box before the image arrives. `loading`
 * stays lazy for every content image; these five are the ones that otherwise
 * shipped with neither attribute.
 */
const DEVLOG_IMAGE_SIZE: Record<string, { width: number; height: number }> = {
  'https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/collage/webp/predecessor.webp':
    { width: 1036, height: 556 },
  'https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/webp/predecessor/safety.webp':
    { width: 1080, height: 2400 },
  'https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/collage/webp/first-flutter.webp':
    { width: 1036, height: 556 },
  'https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/collage/webp/getx-overview.webp':
    { width: 1036, height: 556 },
  'https://cdn.jsdelivr.net/gh/LuoMuLoyal/assets@main/luminous/history/collage/webp/getx-daily.webp':
    { width: 1036, height: 556 },
}

function MarkdownImage({ node, ...props }: ComponentProps<'img'> & { node?: unknown }) {
  void node
  const sized = typeof props.src === 'string' ? DEVLOG_IMAGE_SIZE[props.src] : undefined
  return (
    <img
      {...props}
      loading={props.loading ?? 'lazy'}
      decoding={props.decoding ?? 'async'}
      width={props.width ?? sized?.width}
      height={props.height ?? sized?.height}
    />
  )
}

const options: Options = {
  remarkPlugins: [remarkGfm],
  components: { img: MarkdownImage },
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