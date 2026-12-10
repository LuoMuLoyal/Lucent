#!/usr/bin/env node
/**
 * Renders the raster favicon fallbacks from `public/favicon.svg`.
 *
 * ## Why the rasters exist at all
 *
 * `<link rel="icon" type="image/svg+xml">` covers modern browsers, but Safari
 * 18 and earlier, Windows pinning, and feed readers still fetch
 * `/favicon.ico` or `/apple-touch-icon.png`. An `.ico` cannot be an SVG, and
 * `/favicon.ico` missing is a 404 on every page load.
 *
 * ## Why they are committed, not built
 *
 * Resvg's output is not byte-stable across platforms and library versions, so a
 * build-time step would churn the files on every machine. They are regenerated
 * by hand when the source SVG changes: `pnpm favicons:generate`.
 *
 * ## Why no background tile
 *
 * The icon is drawn on its own (a blue mark with a white node), not on a
 * coloured square. Baking a green tile behind it was the previous site's
 * approach and is wrong for this mark. iOS masks its own corners, so the
 * touch icon gets a transparent background and the mark alone.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Resvg } from '@resvg/resvg-js'
import * as ResEdit from 'resedit'

const here = dirname(fileURLToPath(import.meta.url))
const publicDir = join(here, '..', 'public')
const source = readFileSync(join(publicDir, 'favicon.svg'), 'utf8')

function png(size: number): Buffer {
  return new Resvg(source, { fitTo: { mode: 'width', value: size } })
    .render()
    .asPng()
}

const ico = new ResEdit.Data.IconFile()
for (const size of [48, 32, 16]) {
  ico.icons.push({ data: ResEdit.Data.RawIconItem.from(png(size), size, size, 32) })
}
writeFileSync(join(publicDir, 'favicon.ico'), Buffer.from(ico.generate()))
writeFileSync(join(publicDir, 'apple-touch-icon.png'), png(180))

console.log('generated public/favicon.ico and public/apple-touch-icon.png from public/favicon.svg')