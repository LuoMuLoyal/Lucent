/**
 * Title used when a documentation file has no frontmatter title.
 *
 * The stem of the file is the title. `index.md` takes the parent directory
 * name, because that is the page the folder represents.
 */
export function titleFromFile(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/')
  const file = normalized.split('/').pop() ?? 'untitled'
  const stem = file.replace(/\.[^.]+$/, '')
  if (stem.toLowerCase() === 'index') {
    const parent = normalized.split('/').at(-2)
    return parent && parent.length > 0 ? parent : stem
  }
  return stem
}
