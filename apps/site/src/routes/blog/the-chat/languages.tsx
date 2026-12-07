import { createFileRoute } from '@tanstack/react-router'

import { BlogLayout } from '@/components/shell/BlogLayout'

/**
 * `/blog/the-chat/languages/` — the list of languages ThinkRail highlights.
 *
 * A hand-authored sub-page of a post: it renders through `BlogLayout` but is not
 * a post, so it has no collection entry, no index row, and no install picker.
 * The data is copied from the app rather than imported; the site never depends
 * on it.
 */
const languages: readonly { name: string; files: readonly string[] }[] = [
  { name: 'TypeScript', files: ['.ts', '.cts', '.mts'] },
  { name: 'TSX', files: ['.tsx'] },
  { name: 'JavaScript', files: ['.js', '.cjs', '.mjs'] },
  { name: 'JSX', files: ['.jsx'] },
  { name: 'JSON', files: ['.json'] },
  { name: 'JSON with Comments', files: ['.jsonc', '.code-workspace'] },
  { name: 'Shell', files: ['.sh', '.bash', '.zsh'] },
  { name: 'Python', files: ['.py', '.pyw', '.pyi'] },
  { name: 'CSS', files: ['.css'] },
  { name: 'SCSS', files: ['.scss'] },
  { name: 'HTML', files: ['.html', '.htm', '.xhtml', '.shtml'] },
  { name: 'Markdown', files: ['.md', '.markdown', '.mdown', '.mkdn', '.mdx'] },
  { name: 'YAML', files: ['.yaml', '.yml'] },
  { name: 'TOML', files: ['.toml'] },
  { name: 'Rust', files: ['.rs'] },
  { name: 'Go', files: ['.go'] },
  { name: 'Java', files: ['.java'] },
  { name: 'Kotlin', files: ['.kt', '.kts'] },
  { name: 'Scala', files: ['.scala'] },
  { name: 'Swift', files: ['.swift'] },
  { name: 'C', files: ['.c', '.h'] },
  { name: 'C++', files: ['.cpp', '.cc', '.cxx', '.hpp', '.hh', '.hxx'] },
  { name: 'C#', files: ['.cs', '.csx', '.cake'] },
  { name: 'SQL', files: ['.sql'] },
  { name: 'XML', files: ['.xml', '.xsd', '.xsl', '.xslt', '.svg'] },
  { name: 'Dockerfile', files: ['Dockerfile', 'Containerfile', '.dockerfile'] },
  { name: 'INI', files: ['.ini', '.properties', '.gitconfig', '.editorconfig'] },
  { name: 'Diff', files: ['.diff', '.patch'] },
  { name: 'GraphQL', files: ['.graphql', '.gql'] },
  { name: 'Vue', files: ['.vue'] },
  { name: 'Svelte', files: ['.svelte'] },
  { name: 'Astro', files: ['.astro'] },
  { name: 'Prisma', files: ['.prisma'] },
  { name: 'Lua', files: ['.lua'] },
  { name: 'Ruby', files: ['.rb', '.rbx', '.rake', '.gemspec', 'Rakefile', 'Gemfile'] },
  { name: 'PHP', files: ['.php', '.php4', '.php5', '.phtml'] },
]

const title = 'Supported languages'
const description = `The ${languages.length} programming and markup languages ThinkRail highlights.`

export const Route = createFileRoute('/blog/the-chat/languages')({
  head: () => ({
    meta: [
      { title: `${title} — ThinkRail Blog` },
      { name: 'description', content: description },
      { property: 'og:type', content: 'article' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: 'https://thinkrail.ai/blog/the-chat/languages/' },
      { property: 'og:image', content: 'https://thinkrail.ai/og.png' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [
      { rel: 'canonical', href: 'https://thinkrail.ai/blog/the-chat/languages/' },
      { rel: 'alternate', type: 'application/rss+xml', title: 'ThinkRail Blog', href: '/blog/rss.xml' },
    ],
  }),
  component: LanguagesPage,
})

function LanguagesPage() {
  return (
    <BlogLayout>
      <article className="blog-post">
        <header className="blog-post-header">
          <h1 className="blog-post-title">{title}</h1>
        </header>

        <div className="blog-post-content">
          <p>
            ThinkRail highlights these {languages.length} programming and markup languages in
            the files and diffs it opens, using <a href="https://shiki.style/">Shiki</a>. Languages
            marked “Chat” are also highlighted in code blocks inside the agent&rsquo;s replies.
          </p>
          <table>
            <thead>
              <tr>
                <th>Language</th>
                <th>Files</th>
              </tr>
            </thead>
            <tbody>
              {languages.map((language) => (
                <tr key={language.name}>
                  <td>{language.name}</td>
                  <td>
                    {language.files.map((file, index) => (
                      <span key={file}>
                        {index > 0 && ' '}
                        <code>{file}</code>
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <nav className="blog-post-nav">
          <a href="/blog/the-chat/" className="blog-nav-prev">
            ← The Chat
          </a>
          <a href="/blog/" className="blog-nav-home">
            All Posts
          </a>
          <span />
        </nav>
      </article>
    </BlogLayout>
  )
}