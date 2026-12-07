import ReactMarkdown from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import remarkGfm from 'remark-gfm'

import { fixRawHtml } from './youTubeEmbeds'

export function MarkdownBody({ markdown }: { markdown: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>
      {fixRawHtml(markdown)}
    </ReactMarkdown>
  )
}
