import authorsJson from '../../../content/authors.json'

import { requireSlug, requireText, splitFrontmatter } from '../content/frontmatter'

const postFiles = import.meta.glob('../../../content/blog/*/index.md', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

export interface BlogAuthor {
  id: string
  data: { name: string; url?: string }
}

export interface BlogPost {
  id: string
  body: string
  data: {
    title: string
    slug: string
    date: Date
    author: { id: string }
    draft: boolean
    excerpt?: string
    tags: string[]
  }
}

const authors = authorsJson as Record<string, { name: string; url?: string }>

function loadPosts(): BlogPost[] {
  return Object.entries(postFiles).map(([path, raw]) => {
    const { data, body } = splitFrontmatter(raw)
    const slug = requireSlug(data.slug, path)
    const date = new Date(typeof data.date === 'string' || typeof data.date === 'number' ? data.date : '')
    if (Number.isNaN(date.getTime())) throw new Error(`${path}: date is required`)
    const authorId = requireText(data.author, path, 'author')
    if (!authors[authorId]) throw new Error(`Unknown blog author "${authorId}" in ${path}`)
    const tags = Array.isArray(data.tags) ? data.tags.filter((tag): tag is string => typeof tag === 'string') : []
    return {
      id: path,
      body,
      data: {
        title: requireText(data.title, path, 'title'),
        slug,
        date,
        author: { id: authorId },
        draft: data.draft === true,
        ...(typeof data.excerpt === 'string' ? { excerpt: data.excerpt } : {}),
        tags,
      },
    }
  })
}

export function publishedPosts(): BlogPost[] {
  const posts = loadPosts().filter((post) => !(import.meta.env.PROD && post.data.draft))
  posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime())

  const bySlug = new Map<string, string>()
  for (const post of posts) {
    const existing = bySlug.get(post.data.slug)
    if (existing) {
      throw new Error(`Duplicate blog slug "${post.data.slug}" in ${post.id} (already used by ${existing})`)
    }
    bySlug.set(post.data.slug, post.id)
  }
  return posts
}

export function postPath(post: BlogPost): string {
  return `/blog/${post.data.slug}/`
}

export function postAuthor(post: BlogPost): BlogAuthor {
  const author = authors[post.data.author.id]
  if (!author) throw new Error(`Unknown blog author "${post.data.author.id}" in ${post.id}`)
  return { id: post.data.author.id, data: author }
}
