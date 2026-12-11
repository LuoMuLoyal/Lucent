import type { ReactNode } from 'react'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { postPath, publishedPosts } from '@/lib/blog/blogCollection'

export function BlogLayout({ children }: { children: ReactNode }) {
  /* The index comes first: it is the document every post list is part of, and
   * without it the rail had no entry to mark while the reader was on `/blog/`
   * itself. */
  const files = [
    { href: '/blog/', label: 'README.md' },
    ...publishedPosts().map((post) => ({ href: postPath(post), label: post.data.title })),
  ]
  return (
    <ShellLayout workspace="blog" nav="blog" files={files}>
      {children}
    </ShellLayout>
  )
}
