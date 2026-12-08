import { createFileRoute } from '@tanstack/react-router'

import { BlogLayout } from '@/components/shell/BlogLayout'
import { postPath, publishedPosts } from '@/lib/blog/blogCollection'
import { formatPostDate, readingTimeMinutes } from '@/lib/blog/postMeta'
import { socialPreviewImage, withBase } from '@/lib/sites'
import { pageTitle, usePageTitle } from '@/site-i18n/pageTitle'

const description = 'Updates, tutorials, and insights from the ThinkRail team.'
const title = pageTitle('title.blog')

export const Route = createFileRoute('/blog/')({
  loader: () => ({ posts: publishedPosts() }),
  head: () => ({
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: 'https://thinkrail.ai/blog/' },
      { property: 'og:image', content: socialPreviewImage },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [
      { rel: 'canonical', href: 'https://thinkrail.ai/blog/' },
      { rel: 'alternate', type: 'application/rss+xml', title: 'Luminous Blog', href: withBase('/blog/rss.xml') },
    ],
  }),
  component: BlogIndex,
})

function BlogIndex() {
  usePageTitle('title.blog')
  const { posts } = Route.useLoaderData()

  return (
    <BlogLayout>
      <header className="blog-index-header">
        <h1 className="blog-index-title">Blog</h1>
        <p className="blog-index-subtitle">{description}</p>
      </header>

      <div className="blog-posts-list">
        {posts.map((post) => (
          <a key={post.data.slug} href={postPath(post)} className="blog-post-card">
            <h2 className="blog-post-card-title">{post.data.title}</h2>
            <div className="blog-post-card-meta">
              <time dateTime={post.data.date.toISOString()}>
                {formatPostDate(post.data.date)}
              </time>
              <span className="blog-post-card-reading-time">
                {readingTimeMinutes(post.body)} min read
              </span>
            </div>
            {post.data.excerpt && <p className="blog-post-card-excerpt">{post.data.excerpt}</p>}
            {post.data.tags.length > 0 && (
              <div className="blog-post-card-tags">
                {post.data.tags.map((tag) => (
                  <span key={tag} className="blog-tag">
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </a>
        ))}
      </div>
    </BlogLayout>
  )
}