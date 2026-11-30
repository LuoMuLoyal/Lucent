/**
 * compodoc asset copy.
 *
 * `apps/monolith` generates its API documentation into
 * `docs/reference/generated/compodoc/`. The whole directory is copied into the
 * site's `public/` as static files.
 *
 * It is copied rather than rewritten page by page: compodoc output links to
 * itself across hundreds of files, so rewriting paths would break its own
 * navigation. Here it is only a static asset tree.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'

import type { SyncContext } from './context.ts'
import { walk } from './walk.ts'

export async function copyCompodoc(ctx: SyncContext): Promise<number> {
  const from = join(ctx.repoRoot, 'docs', 'reference', 'generated', 'compodoc')
  const to = join(ctx.appRoot, 'public', 'compodoc')

  await rm(to, { recursive: true, force: true })
  if (!existsSync(from)) return 0

  const files = await walk(from, true)
  for (const file of files) {
    const dest = join(to, relative(from, file))
    await mkdir(dirname(dest), { recursive: true })
    // Binary copy: compodoc ships fonts and images, which utf8 would corrupt.
    await writeFile(dest, await readFile(file))
  }
  return files.length
}
