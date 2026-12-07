import type { ReactNode } from 'react'

import { ShellLayout } from '@/components/shell/ShellLayout'
import { postPath, publishedPosts } from '@/lib/blog/blogCollection'

export function BlogLayout({ children }: { children: ReactNode }) {
  const files = publishedPosts().map((post) => ({ href: postPath(post), label: post.data.title }))
  return (
    <ShellLayout workspace="blog" nav="blog" files={files}>
      {children}
    </ShellLayout>
  )
}
