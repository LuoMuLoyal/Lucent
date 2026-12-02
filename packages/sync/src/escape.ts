/**
 * MDX safety for Markdown written for GitHub and editors.
 *
 * The source repositories contain plain Markdown. MDX treats `<` and `{` as
 * JSX and expression syntax, so a generic type (`Map<string>`) or a placeholder
 * (`{id}`) breaks the whole page at compile time.
 *
 * Only prose is rewritten: fenced code blocks and front matter pass through
 * untouched, because they are not parsed as MDX.
 */

const FENCE = /^\s*(```|~~~)/

/**
 * Replace the characters MDX would misinterpret with HTML entities.
 *
 * `&` is escaped first so that the entities introduced here are not themselves
 * double-escaped.
 */
function escapeText(line: string): string {
  return line
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\{/g, '&#123;')
    .replace(/\}/g, '&#125;')
}

/**
 * Escape an MDX body.
 *
 * Inline code spans are escaped too: their contents still go through the MDX
 * parser, and an unbalanced `{` inside a span is as fatal as one outside.
 */
export function escapeMdx(body: string): string {
  const lines = body.split('\n')
  let inFence = false
  let fenceToken = ''

  return lines
    .map((line) => {
      const fence = FENCE.exec(line)
      if (fence) {
        if (!inFence) {
          inFence = true
          fenceToken = fence[1]
        } else if (line.trimStart().startsWith(fenceToken)) {
          inFence = false
        }
        return line
      }
      return inFence ? line : escapeText(line)
    })
    .join('\n')
}
