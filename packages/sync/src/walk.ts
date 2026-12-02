/** Recursive file discovery. */

import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Every file under `dir`.
 *
 * @param recursive descend into subdirectories (default true)
 */
export async function walk(dir: string, recursive = true): Promise<string[]> {
  const out: string[] = []
  const entries = await readdir(dir, { withFileTypes: true })

  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (recursive) out.push(...(await walk(full, true)))
      continue
    }
    if (entry.isFile()) out.push(full)
  }

  return out
}
