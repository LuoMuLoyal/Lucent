const SLUG_PATTERN = /^[a-z][a-z0-9-]{2,99}$/

const RESERVED_SLUGS = new Set([
  'index',
  'images',
  'assets',
  'feed',
  'rss',
  'atom',
  'api',
  'admin',
  'posts',
  'tags',
  'categories',
])

export interface Frontmatter {
  data: Record<string, unknown>
  body: string
}

export function splitFrontmatter(raw: string): Frontmatter {
  const text = raw.replace(/^\uFEFF/, '')
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match?.[1]) return { data: {}, body: text }
  return { data: parseYaml(match[1]), body: text.slice(match[0].length) }
}

function parseYaml(block: string): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  const lines = block.split(/\r?\n/)
  let index = 0
  while (index < lines.length) {
    const line = lines[index] ?? ''
    if (!line.trim() || line.trimStart().startsWith('#')) {
      index += 1
      continue
    }
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (!field?.[1]) {
      index += 1
      continue
    }
    const key = field[1]
    const rest = field[2] ?? ''
    if (rest.trim() === '') {
      const items: string[] = []
      let next = index + 1
      while (next < lines.length && (lines[next] ?? '').trim().startsWith('- ')) {
        items.push(unquote((lines[next] ?? '').trim().slice(2).trim()))
        next += 1
      }
      if (items.length > 0) {
        data[key] = items
        index = next
        continue
      }
    }
    data[key] = coerce(unquote(rest.trim()))
    index += 1
  }
  return data
}

function unquote(value: string): string {
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replaceAll("''", "'")
  }
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1)
  }
  return value
}

function coerce(value: string): string | number | boolean {
  if (value === 'true') return true
  if (value === 'false') return false
  if (/^-?\d+$/.test(value)) return Number(value)
  return value
}

export function requireSlug(value: unknown, file: string): string {
  if (typeof value !== 'string' || !SLUG_PATTERN.test(value)) {
    throw new Error(
      `${file}: slug must be 3-100 characters, start with a lowercase letter, and contain only lowercase letters, numbers, and hyphens`,
    )
  }
  if (RESERVED_SLUGS.has(value)) {
    throw new Error(`${file}: slug is a reserved name (${[...RESERVED_SLUGS].join(', ')})`)
  }
  return value
}

export function requireText(value: unknown, file: string, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${file}: ${field} is required`)
  }
  return value
}
