/**
 * Post-build steps for the static output.
 *
 * Runs after `vite build`, alongside the search index:
 *   - writes `.nojekyll`, so GitHub Pages serves the output verbatim instead of
 *     running it through Jekyll (which drops any file or directory whose name
 *     starts with an underscore);
 *   - copies `index.html` to `404.html`, so Pages falls back to the app shell
 *     on unknown paths instead of showing its own error page.
 */
import { copyFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outDir = join(here, '..', '..', 'dist', 'client')

await writeFile(join(outDir, '.nojekyll'), '', 'utf8')
await copyFile(join(outDir, 'index.html'), join(outDir, '404.html'))

console.log('[finalize] wrote .nojekyll and 404.html')
