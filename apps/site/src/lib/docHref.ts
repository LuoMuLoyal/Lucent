/**
 * Turn a Markdown link into the route fumadocs publishes.
 *
 * Source documents link the way a repository reader does: `foo.md`,
 * `../bar.md`, `dir/README.md`. The docs app has one route, `/docs/$`.
 * A relative `href` handed to the router is resolved against that template.
 * `../` pops the `$` and drops the section, leaving `/docs/reference/x.md`.
 * A link with no `./` or `../` is appended after `$`, and the splat consumes
 * the rest, so the href collapses to the page that is already open.
 *
 * `source.resolveHref` knows both the file and the route, but only for hrefs
 * that start with `./` or `../`, and only for the filename that was published.
 * Sync lowercases paths and publishes a directory `README.md` as `index.md`.
 * Those rewrites happen before the lookup. A miss still becomes an absolute
 * `/docs/...` path, because a relative href must not reach the router.
 */

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const MARKDOWN_FILE = /\.mdx?$/i

export interface DocHrefPage {
  path: string
}

export interface DocHrefSource<Page extends DocHrefPage = DocHrefPage> {
  resolveHref: (href: string, page: Page) => string
}

/** Resolve one Markdown `href` against the page it was written on. */
export function resolveDocHref<Page extends DocHrefPage>(
  source: DocHrefSource<Page>,
  page: Page,
  href: string,
): string {
  if (href.startsWith('#') || href.startsWith('//') || SCHEME.test(href)) return href

  const { pathname, suffix } = splitSuffix(href)
  if (!MARKDOWN_FILE.test(pathname)) return href

  if (pathname.startsWith('/docs/') || pathname === '/docs') {
    return stripPublishedRoute(pathname) + suffix
  }

  const lookup = toRelativeLookup(page.path, pathname)
  const resolved = source.resolveHref(lookup, page)
  if (resolved !== lookup) return resolved + suffix
  return absoluteFromFile(page.path, lookup) + suffix
}

function splitSuffix(href: string): { pathname: string; suffix: string } {
  const hash = href.indexOf('#')
  const query = href.indexOf('?')
  let end = href.length
  if (hash !== -1) end = Math.min(end, hash)
  if (query !== -1) end = Math.min(end, query)
  return { pathname: href.slice(0, end), suffix: href.slice(end) }
}

/**
 * A href `source.resolveHref` will look up: `./` or `../`, lowercased, with a
 * directory README renamed to the `index.md` sync publishes.
 */
function toRelativeLookup(pagePath: string, pathname: string): string {
  const page = pagePath.replaceAll('\\', '/')
  let target = pathname.replaceAll('\\', '/')

  if (target.startsWith('/')) {
    const section = page.split('/').find((segment) => segment.length > 0) ?? ''
    target = `${section}/${target.replace(/^\/+/, '')}`
    target = publishName(target)
    return relativeTo(page.split('/').slice(0, -1), target.split('/'))
  }

  if (!target.startsWith('./') && !target.startsWith('../')) target = `./${target}`
  return publishName(target)
}

/** Lowercase a repo path and map a trailing `README.md` to `index.md`. */
function publishName(href: string): string {
  const segments = href.split('/')
  return segments
    .map((segment, index) => {
      if (segment === '.' || segment === '..') return segment
      const lower = segment.toLowerCase()
      if (index === segments.length - 1 && lower === 'readme.md') return 'index.md'
      return lower
    })
    .join('/')
}

function relativeTo(fromDir: string[], target: string[]): string {
  const to = target.filter((segment) => segment.length > 0)
  let shared = 0
  while (shared < fromDir.length && shared < to.length && fromDir[shared] === to[shared]) {
    shared++
  }
  const parts = [...Array.from({ length: fromDir.length - shared }, () => '..'), ...to.slice(shared)]
  if (parts.length === 0 || parts[0] !== '..') return `./${parts.join('/')}`
  return parts.join('/')
}

function absoluteFromFile(pagePath: string, lookup: string): string {
  const dir = pagePath.replaceAll('\\', '/').split('/').slice(0, -1).join('/')
  const joined = joinPath(dir, lookup).replace(MARKDOWN_FILE, '')
  const slugs = joined.split('/').filter((segment) => segment.length > 0)
  // Only the final `index` is the directory route. An earlier segment named
  // `index` is a directory and stays.
  if (slugs[slugs.length - 1] === 'index') slugs.pop()
  return slugs.length === 0 ? '/docs' : `/docs/${slugs.join('/')}`
}

function joinPath(dir: string, href: string): string {
  const out: string[] = []
  for (const segment of `${dir}/${href}`.split('/')) {
    if (segment === '..') out.pop()
    else if (segment !== '' && segment !== '.') out.push(segment)
  }
  return out.join('/')
}

function stripPublishedRoute(pathname: string): string {
  const stripped = publishName(pathname).replace(MARKDOWN_FILE, '')
  return stripped.endsWith('/index') ? stripped.slice(0, -'/index'.length) : stripped
}
