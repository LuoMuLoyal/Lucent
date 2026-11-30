/**
 * Hand-written navigation overlay.
 *
 * Section landing pages (`index.mdx`) and per-directory `meta.json` live in
 * `content/nav/` and are copied into `content/docs/` after the sync. They must
 * be copied last: the sync deletes `content/docs/{lucent,luminous}` wholesale,
 * so anything written before that would be wiped.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import type { SyncContext } from './context.ts'
import { walk } from './walk.ts'

/** Copy `content/nav/**` verbatim into `content/docs/**`; returns the file count. */
export async function copyNav(ctx: SyncContext): Promise<number> {
  const navRoot = join(ctx.appRoot, 'content', 'nav')
  if (!existsSync(navRoot)) return 0

  let count = 0
  for (const file of await walk(navRoot, true)) {
    const dest = join(ctx.contentDir, relative(navRoot, file))
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, await readFile(file))
    count++
  }
  return count
}

/**
 * Assert every copied navigation file is git-ignored.
 *
 * `git check-ignore` is asked directly instead of re-implementing `.gitignore`
 * semantics here: negation, anchoring and nested files are easy to get subtly
 * wrong, and a wrong answer surfaces only as stray untracked files.
 */
export async function assertCopiesIgnored(ctx: SyncContext): Promise<void> {
  const navRoot = join(ctx.appRoot, 'content', 'nav')
  if (!existsSync(navRoot) || !existsSync(join(ctx.repoRoot, '.git'))) return

  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const run = promisify(execFile)

  const copies = (await walk(navRoot, true)).map((file) =>
    relative(ctx.repoRoot, join(ctx.contentDir, relative(navRoot, file))).split('\\').join('/'),
  )

  const notIgnored: string[] = []
  for (const rel of copies) {
    try {
      await run('git', ['check-ignore', '-q', rel], { cwd: ctx.repoRoot })
    } catch {
      notIgnored.push(rel)
    }
  }

  if (notIgnored.length > 0) {
    throw new Error(
      'These files copied from content/nav/ are not git-ignored:\n' +
        notIgnored.map((file) => `  ${file}`).join('\n') +
        '\n\nAdd the matching directory to the repository .gitignore: they are build-time copies.\n' +
        '  Keep the patterns unanchored: a leading slash would bind them to the repository root.',
    )
  }
}
