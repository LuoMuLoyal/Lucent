/**
 * Rewrite Markdown file links into documentation routes at compile time.
 *
 * Source documents link the way a repository does: `./page.md`,
 * `dir/page.md`, `../other.md#section`. The site route for that file drops
 * the extension (`getSlugs` in fumadocs), and nothing else in the pipeline
 * touches the href. Emitted as written, the browser resolves it against the
 * page URL and the result still ends in `.md`, which is not a prerendered
 * route.
 *
 * Doing this in the remark pass means the compiled MDX already carries the
 * route. Prerender and client-side navigation both read that module, so the
 * href does not depend on a server-only component.
 *
 * A link is rewritten only when it resolves to a file under `content/docs`.
 * Repository paths that leave that tree (`../AGENTS.md`, a module README
 * still addressed by its source location) stay as written: they are not
 * pages, and inventing a `/docs` URL for them would just move the 404.
 */
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

const FILE_LINK = /\.mdx?$/i

/** Match fumadocs `encodeSlug`: `encodeURI`, then encode the characters it leaves. */
function encodeSlug(segment: string): string {
  return encodeURI(segment).replace(/[#?]/g, encodeURIComponent)
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function isFile(candidate: string): boolean {
  if (!existsSync(candidate)) return false
  try {
    return statSync(candidate).isFile()
  } catch {
    return false
  }
}

/**
 * Find the on-disk page for a path that was resolved from a Markdown link.
 *
 * Sync lowercases every path segment, while the link text keeps the source
 * casing (`TODO.md`). `README.md` is not copied; the section landing page
 * that replaces it is `index.mdx`.
 */
function locatePage(candidate: string, contentDir: string): string | undefined {
  const folded = foldCase(candidate, contentDir)
  const attempts = [candidate, folded, swapExtension(candidate), folded ? swapExtension(folded) : undefined]

  for (const attempt of attempts) {
    if (attempt && isInside(contentDir, attempt) && isFile(attempt)) return attempt
  }

  const base = path.basename(folded ?? candidate)
  if (/^readme\.mdx?$/i.test(base)) {
    const dir = path.dirname(folded ?? candidate)
    for (const name of ['index.mdx', 'index.md']) {
      const index = path.join(dir, name)
      if (isInside(contentDir, index) && isFile(index)) return index
    }
  }

  return undefined
}

function foldCase(candidate: string, contentDir: string): string | undefined {
  const relative = path.relative(contentDir, candidate)
  if (!isInside(contentDir, candidate)) return undefined
  return path.join(contentDir, ...relative.split(path.sep).map((segment) => segment.toLowerCase()))
}

function swapExtension(file: string): string | undefined {
  if (file.toLowerCase().endsWith('.mdx')) return `${file.slice(0, -4)}.md`
  if (file.toLowerCase().endsWith('.md')) return `${file.slice(0, -3)}.mdx`
  return undefined
}

/** Turn a content file into its public route, without the deployment prefix. */
export function routeForPage(contentDir: string, file: string): string {
  let relative = path.relative(contentDir, file).split(path.sep).join('/')
  relative = relative.replace(/\.mdx?$/i, '')
  if (relative === 'index') relative = ''
  else if (relative.endsWith('/index')) relative = relative.slice(0, -'/index'.length)

  const segments = relative.split('/').filter((segment) => segment.length > 0).map(encodeSlug)
  return segments.length === 0 ? '/docs' : `/docs/${segments.join('/')}`
}

function splitSuffix(href: string): { pathname: string; suffix: string } {
  const cut = href.search(/[?#]/)
  if (cut === -1) return { pathname: href, suffix: '' }
  return { pathname: href.slice(0, cut), suffix: href.slice(cut) }
}

/**
 * Resolve `href` as written in `fromFile` to a `/docs/...` route.
 *
 * Returns `href` unchanged when it is not a relative (or `/docs/...`)
 * Markdown path, or when no page file backs it.
 */
export function rewriteDocHref(href: string, fromFile: string, contentDir: string): string {
  if (href.length === 0 || href.startsWith('#') || href.startsWith('?')) return href

  const { pathname, suffix } = splitSuffix(href)
  if (pathname.length === 0 || pathname.startsWith('//') || pathname.includes(':')) return href
  if (!FILE_LINK.test(pathname)) return href

  const root = path.resolve(contentDir)
  let absolute: string
  if (pathname.startsWith('/docs/')) {
    const decoded = decodePath(pathname.slice('/docs/'.length))
    absolute = path.resolve(root, decoded)
  } else if (pathname.startsWith('/')) {
    return href
  } else {
    absolute = path.resolve(path.dirname(fromFile), decodePath(pathname))
  }

  const page = locatePage(absolute, root)
  if (!page) return href
  return `${routeForPage(root, page)}${suffix}`
}

function decodePath(value: string): string {
  try {
    return decodeURI(value)
  } catch {
    return value
  }
}

interface UrlNode {
  type: string
  url?: string
  children?: UrlNode[]
}

function walk(node: UrlNode, visit: (node: UrlNode) => void): void {
  visit(node)
  if (!node.children) return
  for (const child of node.children) walk(child, visit)
}

/**
 * Remark plugin. Pass it uncalled in `remarkPlugins`: unified invokes it and
 * uses the returned transformer.
 *
 * The content root is the `content/docs` directory that contains the file
 * being compiled. Files outside that tree are left alone.
 */
export function remarkRewriteDocLinks(): (tree: UrlNode, file: { path?: string; cwd?: string }) => void {
  return (tree, file) => {
    if (!file.path) return
    const fromFile = path.resolve(file.cwd ?? process.cwd(), file.path)
    const contentDir = findContentDir(fromFile)
    if (!contentDir) return

    walk(tree, (node) => {
      if ((node.type !== 'link' && node.type !== 'definition') || typeof node.url !== 'string') return
      node.url = rewriteDocHref(node.url, fromFile, contentDir)
    })
  }
}

function findContentDir(file: string): string | undefined {
  let dir = path.dirname(file)
  for (let depth = 0; depth < 16; depth++) {
    if (path.basename(dir) === 'docs' && path.basename(path.dirname(dir)) === 'content') return dir
    const parent = path.dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
  return undefined
}
