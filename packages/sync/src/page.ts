/**
 * Front matter handling.
 *
 * fumadocs requires `title` on every page. Source documents usually put the
 * heading in the body instead, so the title is taken from the first `# heading`
 * and prepended to the front matter.
 */

export interface ParsedPage {
  /** Raw front matter lines, without the `---` fences. */
  frontmatter: string[]
  /** Everything after the closing fence. */
  body: string
}

/** Split a document into front matter and body. */
export function splitFrontmatter(raw: string): ParsedPage {
  const normalized = raw.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) {
    return { frontmatter: [], body: normalized }
  }

  const end = normalized.indexOf('\n---', 3)
  if (end === -1) {
    // An unterminated block is body, not front matter: guessing would swallow
    // an entire document to salvage a stray rule.
    return { frontmatter: [], body: normalized }
  }

  const block = normalized.slice(4, end)
  const bodyStart = normalized.indexOf('\n', end + 1)
  return {
    frontmatter: block.split('\n').filter((line) => line.trim() !== ''),
    body: bodyStart === -1 ? '' : normalized.slice(bodyStart + 1),
  }
}

/** Read `key: value` from front matter lines. */
export function readField(frontmatter: string[], key: string): string | undefined {
  const prefix = `${key}:`
  for (const line of frontmatter) {
    if (line.startsWith(prefix)) {
      return line
        .slice(prefix.length)
        .trim()
        .replace(/^['"]|['"]$/g, '')
    }
  }
  return undefined
}

/**
 * Remove the leading `# heading` from a body and return it as the title.
 *
 * Only the first line matters: a `#` later in the document is a heading, not
 * the page title.
 */
export function extractTitle(body: string): { title?: string; body: string } {
  const lines = body.split('\n')
  let index = 0
  while (index < lines.length && lines[index].trim() === '') index++

  const line = lines[index] ?? ''
  const match = /^#\s+(.+?)\s*$/.exec(line)
  if (!match) return { body }

  return { title: match[1], body: lines.slice(index + 1).join('\n') }
}

/** Quote a title for YAML front matter. */
function yamlString(value: string): string {
  return JSON.stringify(value)
}

/**
 * Count `# headings` outside fenced code.
 *
 * A fence may contain Markdown samples; counting their headings would make a
 * document look like it has sections it does not have.
 */
function countTopLevelHeadings(body: string): number {
  let inFence = false
  let fenceToken = ''
  let count = 0
  for (const line of body.split('\n')) {
    const fence = /^\s*(```|~~~)/.exec(line)
    if (fence) {
      if (!inFence) {
        inFence = true
        fenceToken = fence[1] ?? ''
      } else if (line.trimStart().startsWith(fenceToken)) {
        inFence = false
      }
      continue
    }
    if (!inFence && /^#\s+\S/.test(line)) count++
  }
  return count
}

/**
 * Assemble the final MDX page.
 *
 * `title` is always written: fumadocs validates the schema at build time and a
 * missing title fails the build rather than the page.
 *
 * The body's opening `# heading` is dropped when it titles the document: most
 * documents carry both a front-matter `title` (which drives the page header) and
 * a heading that repeats it, and keeping both renders the title twice.
 *
 * A document with **several** `# headings` is not titling itself — it is using
 * them as section headings. That is the shape of the Open Knowledge Format
 * bundle root (`# Specs`, `# Explanation`, …), and stripping the first one
 * silently deleted a section. Counting them is the reliable signal; comparing
 * the strings is not, because the heading is often translated while the front
 * matter is not.
 */
export function buildPage(
  raw: string,
  options: { title?: string; description?: string },
): string {
  const { frontmatter, body } = splitFrontmatter(raw)
  const declaredTitle = readField(frontmatter, 'title')
  const { title: headingTitle, body: bodyWithoutHeading } = extractTitle(body)

  const title = declaredTitle ?? headingTitle ?? options.title ?? 'Untitled'
  const description = readField(frontmatter, 'description') ?? options.description
  const headingsAreSections = countTopLevelHeadings(body) > 1
  const finalBody = declaredTitle && headingsAreSections ? body : bodyWithoutHeading

  const kept = frontmatter.filter(
    (line) => !line.startsWith('title:') && !line.startsWith('description:'),
  )

  const head = [`title: ${yamlString(title)}`]
  if (description) head.push(`description: ${yamlString(description)}`)
  head.push(...kept)

  return `---\n${head.join('\n')}\n---\n\n${finalBody.trimStart()}\n`
}
