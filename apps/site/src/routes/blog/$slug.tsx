import { createFileRoute, notFound } from '@tanstack/react-router'
import { MarkdownBody } from '@/lib/content/MarkdownBody'

import { BlogLayout } from '@/components/shell/BlogLayout'
import { InstallLauncher } from '@/components/shell/InstallLauncher'
import { InstallPicker } from '@/components/shell/InstallPicker'
import { postAuthor, postPath, publishedPosts } from '@/lib/blog/blogCollection'
import { formatPostDate, readingTimeMinutes } from '@/lib/blog/postMeta'
import { socialPreviewImage, withBase } from '@/lib/sites'

export const Route = createFileRoute('/blog/$slug')({
  loader: ({ params }) => {
    const posts = publishedPosts()
    const index = posts.findIndex((post) => post.data.slug === params.slug)
    if (index < 0) throw notFound()
    return {
      post: posts[index]!,
      newer: posts[index - 1] ?? null,
      older: posts[index + 1] ?? null,
    }
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {}
    const { post } = loaderData
    const url = `https://thinkrail.ai${postPath(post)}`
    return {
      meta: [
        { title: `${post.data.title} — ThinkRail Blog` },
        ...(post.data.excerpt ? [{ name: 'description', content: post.data.excerpt }] : []),
        { property: 'og:type', content: 'article' },
        { property: 'og:title', content: post.data.title },
        ...(post.data.excerpt ? [{ property: 'og:description', content: post.data.excerpt }] : []),
        { property: 'og:url', content: url },
        { property: 'og:image', content: socialPreviewImage },
        { name: 'twitter:card', content: 'summary_large_image' },
        { property: 'article:published_time', content: post.data.date.toISOString() },
      ],
      links: [
        { rel: 'canonical', href: url },
        {
          rel: 'alternate',
          type: 'application/rss+xml',
          title: 'ThinkRail Blog',
          href: withBase('/blog/rss.xml'),
        },
      ],
    }
  },
  component: BlogPostPage,
})

function BlogPostPage() {
  const { post, newer, older } = Route.useLoaderData()
  const author = postAuthor(post)

  return (
    <BlogLayout>
      <article className="blog-post">
        <header className="blog-post-header">
          <h1 className="blog-post-title">{post.data.title}</h1>
          <div className="blog-post-meta">
            <span className="blog-post-author">
              {author.data.url ? (
                <a className="blog-post-author-link" href={author.data.url} rel="author">
                  {author.data.name}
                </a>
              ) : (
                author.data.name
              )}
            </span>
            <time className="blog-post-date" dateTime={post.data.date.toISOString()}>
              {formatPostDate(post.data.date)}
            </time>
            <span className="blog-post-reading-time">
              {readingTimeMinutes(post.body)} min read
            </span>
            {post.data.tags.length > 0 && (
              <div className="blog-post-tags">
                {post.data.tags.map((tag) => (
                  <span key={tag} className="blog-tag">
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
          <InstallLauncher placement="post" />
        </header>

        <div className="blog-post-content">
          <MarkdownBody markdown={post.body} />
        </div>

        <section className="blog-post-install" aria-label="Install ThinkRail">
          <InstallPicker idPrefix="blog" />
        </section>

        <nav className="blog-post-nav">
          {newer ? (
            <a href={postPath(newer)} className="blog-nav-prev">
              ← {newer.data.title}
            </a>
          ) : (
            <span />
          )}
          <a href="/blog/" className="blog-nav-home">
            All Posts
          </a>
          {older ? (
            <a href={postPath(older)} className="blog-nav-next">
              {older.data.title} →
            </a>
          ) : (
            <span />
          )}
        </nav>
      </article>
    </BlogLayout>
  )
}