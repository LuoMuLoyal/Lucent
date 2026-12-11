/**
 * The shape of `dist/client`, including the prerender regression that used to
 * pass a green build.
 *
 * A documentation page that threw during `renderToReadableStream` was still
 * written: ~166 KB of shell, a title, and `<!--$!--><template></template>`
 * where the article should be. File existence cannot see that. This script
 * reads one real page and requires its body.
 *
 * `.github/workflows/site.yml` runs this as "Check output shape". `pnpm build`
 * runs it too, so a local build fails the same way CI does.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = join(appRoot, 'dist', 'client')

function fail(message: string): never {
  console.error(`[check-output] ${message}`)
  process.exit(1)
}

function requireFile(relative: string) {
  const path = join(out, relative)
  try {
    if (!statSync(path).isFile()) fail(`missing ${relative}`)
  } catch {
    fail(`missing ${relative}`)
  }
}

requireFile('index.html')
requireFile('.nojekyll')
requireFile('404.html')
requireFile('api/search.json')
try {
  if (!statSync(join(out, 'assets')).isDirectory()) fail('missing assets/')
} catch {
  fail('missing assets/')
}

function countHtml(dir: string): number {
  let count = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) count += countHtml(path)
    else if (entry.name === 'index.html') count += 1
  }
  return count
}

let pages = 0
try {
  pages = countHtml(join(out, 'docs'))
} catch {
  fail('missing docs/')
}
if (pages <= 100) fail(`only ${pages} documentation pages`)

const samplePath = join(out, 'docs', 'getting-started', 'index.html')
let sample = ''
try {
  sample = readFileSync(samplePath, 'utf8')
} catch {
  fail('missing docs/getting-started/index.html')
}

// Phrases from the hand-written getting-started page. A shell has the title
// and none of the article.
const bodyMarkers = ['文档来自两个仓库', '先确定你在问什么']
for (const marker of bodyMarkers) {
  if (!sample.includes(marker)) {
    fail(`docs/getting-started/index.html has no article text (${marker})`)
  }
}
// React's client fallback for a prerender that suspended or threw.
if (sample.includes('<!--$!-->')) {
  fail('docs/getting-started/index.html still has the SSR fallback marker <!--$!-->')
}

const graphPath = join(out, 'graph', 'index.html')
let graphHtml = ''
try {
  graphHtml = readFileSync(graphPath, 'utf8')
} catch {
  fail('missing graph/index.html')
}
if (graphHtml.includes('<!--$!-->')) {
  fail('graph/index.html still has the SSR fallback marker <!--$!-->')
}
if (!graphHtml.includes('Loading graph') && !graphHtml.includes('正在加载图谱')) {
  fail('graph/index.html did not prerender the graph shell')
}

const devlogPath = join(out, 'blog', 'from-health-assistant-to-luminous', 'index.html')
let devlog = ''
try {
  devlog = readFileSync(devlogPath, 'utf8')
} catch {
  fail('missing the devlog article')
}
if (!devlog.includes('loading="lazy"') || !devlog.includes('width="1036"') || !devlog.includes('height="2400"')) {
  fail('devlog images are missing lazy loading or explicit dimensions')
}

/** Above this, a chunk is the old whole-corpus bundle again. */
const MAX_ASSET_BYTES = 6_000_000
function walkAssets(dir: string) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walkAssets(path)
    else if (entry.name.endsWith('.js')) {
      const size = statSync(path).size
      if (size > MAX_ASSET_BYTES) {
        fail(`${path} is ${(size / 1048576).toFixed(1)} MB; a documentation payload regressed into one chunk`)
      }
    }
  }
}
walkAssets(join(out, 'assets'))

const searchPath = join(out, 'api', 'search.json')
// One read: size and gzip come from the same bytes. A stat-then-read is a
// check/use race, and the size we care about is the buffer we actually gzip.
let searchRaw: Buffer
try {
  searchRaw = readFileSync(searchPath)
} catch {
  fail('missing search index')
}
const searchBytes = searchRaw.length
const searchGzip = gzipSync(searchRaw).length
/** Was ~26 MB / ~8 MB gzip when archives and the sorting copy were included. */
const MAX_SEARCH_BYTES = 12_000_000
if (searchBytes > MAX_SEARCH_BYTES) {
  fail(
    `api/search.json is ${(searchBytes / 1048576).toFixed(1)} MB; the default index should not carry the archive`,
  )
}

console.log(
  `output ok: ${pages} documentation pages, getting-started ${sample.length} bytes, search.json ${(searchBytes / 1048576).toFixed(1)} MB (${(searchGzip / 1048576).toFixed(1)} MB gzip)`,
)
