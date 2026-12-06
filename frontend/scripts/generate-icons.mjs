// Generates the NafaFlow brand assets (SVG) and rasterises the PWA icons with sharp.
//  - "official": the supplied logo, mark and app icon (src/assets/brand/source), used as is, with derived dark/mono/stacked variants (default, drives favicon + PWA icons)
//  - concept-a/b/c: the three alternative concepts from the first brand exploration, recoloured to the new palette
// The alternative concepts use Montserrat SemiBold (SIL OFL) converted to outlines so SVGs never depend on installed fonts.
// Run: npm run icons
import { mkdir, writeFile, copyFile, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import opentype from 'opentype.js'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const conceptsDir = join(root, 'src/assets/brand/concepts')
const publicDir = join(root, 'public')

// Official brand palette plus tints derived from it (kept in step with src/styles/tokens.css)
const P = {
  porcelain: '#FAF8F7',
  pink: '#F8E0E6',
  plum: '#412D3A',
  blush: '#F9ECEF',
  rose: '#E2CBD1',
  muted: '#6B5A64',
}

const fontBuf = await readFile(join(root, 'node_modules/@fontsource/montserrat/files/montserrat-latin-600-normal.woff'))
const font = opentype.parse(fontBuf.buffer.slice(fontBuf.byteOffset, fontBuf.byteOffset + fontBuf.byteLength))
const TRACK = -12 // 1/1000 em

const svg = (viewBox, body, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" ${extra}>${body}</svg>\n`
const group = (inner, transform) => `<g transform="${transform}">${inner}</g>`
const r = (n) => Math.round(n * 100) / 100

// Text as outlines. Returns { d, width }.
function textOutline(text, size) {
  const opts = { kerning: true, tracking: TRACK }
  const path = font.getPath(text, 0, 0, size, opts)
  return { d: path.toPathData(2), width: font.getAdvanceWidth(text, size, opts) }
}
const wordmarkPath = (text, size, x, baseline, fill, anchor = 'start') => {
  const { d, width } = textOutline(text, size)
  const dx = anchor === 'middle' ? x - width / 2 : x
  return { svg: `<path transform="translate(${r(dx)} ${r(baseline)})" d="${d}" fill="${fill}"/>`, width }
}

// ---------------------------------------------------------------------------------------------
// Official logo set. The supplied artwork in src/assets/brand/source/ is the source of truth and is
// never redrawn here. Dark, mono and stacked variants and the PWA icons are derived from it.
const sourceDir = join(root, 'src/assets/brand/source')
const PLUM = '#412D3A'
const PINK = '#F8E0E6'

async function officialFiles() {
  const logo = await readFile(join(sourceDir, 'NafaFlow-logo.svg'), 'utf8')
  const mark = await readFile(join(sourceDir, 'NafaFlow-mark.svg'), 'utf8')
  const icon = await readFile(join(sourceDir, 'NafaFlow-app-icon.svg'), 'utf8')
  const files = {}

  // Recolours: dark = for plum backgrounds, mono = one ink with the ribbon as a tint of it
  const dark = (src) => src.replaceAll(PLUM, P.porcelain)
  const mono = (src) => src.replaceAll(`fill="${PINK}"`, `fill="${PLUM}" fill-opacity="0.28"`)

  files['horizontal.svg'] = logo
  files['horizontal-dark.svg'] = dark(logo)
  files['horizontal-mono.svg'] = mono(logo)
  files['mark.svg'] = mark
  files['mark-light.svg'] = mark
  files['mark-dark.svg'] = dark(mark)
  files['mark-mono.svg'] = mono(mark)

  // Stacked lockup: the same mark and wordmark paths, mark above, wordmark centred below
  const markGroup = logo.match(/<g id="mark">[\s\S]*?<\/g>/)[0]
  const wordPath = logo.match(/<path id="wordmark"[\s\S]*?\/>/)[0]
  const stacked = (recolour) =>
    recolour(
      svg(
        '0 0 760 340',
        `<g transform="translate(${r(380 - 141 * 1.2)} ${r(10 - 12 * 1.2)}) scale(1.2)">${markGroup}</g>` +
          `<g transform="translate(-263.5 183.15)">${wordPath}</g>`,
        'role="img" aria-label="NafaFlow"',
      ),
    )
  files['wordmark.svg'] = stacked((x) => x)
  files['wordmark-dark.svg'] = stacked(dark)

  // App icon and favicon: the supplied tile as is (plum tile, Pale Pink ring, white mark)
  files['favicon.svg'] = icon
  files['pwa-icon.svg'] = icon

  // Full-bleed plum for maskable and Apple icons (the OS applies its own mask), glyph scaled into the safe zone
  const glyph = icon.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<title[\s\S]*?<\/title>/, '').replace(/<rect[^>]*\/>/g, '')
  const fullBleed = (scale) =>
    svg('0 0 512 512', `<rect width="512" height="512" fill="${PLUM}"/><g transform="translate(256 256) scale(${scale}) translate(-258 -244)">${glyph}</g>`)
  files['pwa-maskable.svg'] = fullBleed(0.8)
  files['apple-touch.svg'] = fullBleed(0.9)
  return files
}

// ---------------------------------------------------------------------------------------------
// Alternative concepts (A, B, C) from the first exploration, 64 x 64 marks.
const altThemes = {
  light: { stroke: P.plum, fill: P.blush, hi: P.muted, dot: P.pink, wordmark: P.plum, wordmarkHi: P.muted },
  dark: { stroke: P.porcelain, fill: 'none', hi: P.pink, dot: P.rose, wordmark: P.porcelain, wordmarkHi: P.pink },
  mono: { stroke: P.plum, fill: 'none', hi: P.plum, dot: 'none', wordmark: P.plum, wordmarkHi: P.plum },
}

const altMarks = {
  // A: calendar with a rising line that returns into a recovered slot
  A: (t) => `
  <rect x="7" y="13" width="50" height="45" rx="11" fill="${t.fill}" stroke="${t.stroke}" stroke-width="3.5"/>
  <path d="M21 7v11M43 7v11M7 26h50" stroke="${t.stroke}" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M15 49l10-9 7 5 13-13M38 32h8v8" stroke="${t.hi}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="47" cy="49" r="4.2" fill="${t.dot}" stroke="${t.hi}" stroke-width="2.4"/>`,
  // B: interlocking N and F sharing one stem; the diagonal is the rescued time
  B: (t) => `
  <path d="M14 52V12M14 12l26 40" stroke="${t.hi}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M40 52V12h16M40 31h12" stroke="${t.stroke}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="53" cy="49" r="4.5" fill="${t.dot}" stroke="${t.hi}" stroke-width="2.4"/>`,
  // C: open time dial with an opportunity arrow leaving the gap
  C: (t) => `
  <path d="M53.25 26.31A22 22 0 1 1 37.69 10.75" stroke="${t.stroke}" stroke-width="4.5" stroke-linecap="round"/>
  <path d="M32 33V21M32 33l8 5" stroke="${t.stroke}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M40 24l16-16M44 8h12v12" stroke="${t.hi}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="32" cy="32" r="3.2" fill="${t.dot === 'none' ? t.stroke : t.dot}" stroke="${t.hi}" stroke-width="2"/>`,
}

const altFavicons = {
  A: `<rect width="64" height="64" rx="14" fill="${P.plum}"/>
  <path d="M20 8v9M44 8v9" stroke="${P.pink}" stroke-width="5" stroke-linecap="round"/>
  <path d="M14 48l14-14 8 7 16-17M40 24h12v12" stroke="${P.porcelain}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
  B: `<rect width="64" height="64" rx="14" fill="${P.plum}"/>
  <path d="M15 50V14l22 36V14M37 14h13M37 32h10" stroke="${P.porcelain}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="52" cy="50" r="4" fill="${P.pink}"/>`,
  C: `<rect width="64" height="64" rx="14" fill="${P.plum}"/>
  <path d="M51 28A20 20 0 1 1 36 12" stroke="${P.porcelain}" stroke-width="6" stroke-linecap="round"/>
  <path d="M34 34l17-17M40 16h11v11" stroke="${P.pink}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
}

function altFiles(key) {
  const files = {}
  const word = textOutline('NafaFlow', 34)
  const capH = 34 * (font.tables.os2.sCapHeight / font.unitsPerEm)
  const W = Math.ceil(76 + word.width + 4)
  for (const [name, t] of Object.entries(altThemes)) {
    const suffix = name === 'light' ? '' : `-${name}`
    const mark = altMarks[key](t)
    const wm = wordmarkPath('NafaFlow', 34, 76, 32 + capH / 2, t.wordmark)
    files[`mark${suffix}.svg`] = svg('0 0 64 64', mark, 'role="img" aria-label="NafaFlow mark"')
    files[`horizontal${suffix}.svg`] = svg(`0 0 ${W} 64`, mark + wm.svg, 'role="img" aria-label="NafaFlow"')
  }
  files['mark-light.svg'] = files['mark.svg']
  for (const name of ['light', 'dark']) {
    const t = altThemes[name]
    const size = 30
    const wm = wordmarkPath('NafaFlow', size, 90, 108, t.wordmark, 'middle')
    files[name === 'light' ? 'wordmark.svg' : 'wordmark-dark.svg'] = svg('0 0 180 120', group(altMarks[key](t), 'translate(58 0)') + wm.svg, 'role="img" aria-label="NafaFlow"')
  }
  files['favicon.svg'] = svg('0 0 64 64', altFavicons[key], 'role="img" aria-label="NafaFlow"')
  const glyph = (s) => group(altMarks[key](altThemes.dark), `translate(${(64 - 64 * s) / 2} ${(64 - 64 * s) / 2}) scale(${s})`)
  files['pwa-icon.svg'] = svg('0 0 64 64', `<rect width="64" height="64" fill="${P.plum}"/>${glyph(0.72)}`)
  files['pwa-maskable.svg'] = svg('0 0 64 64', `<rect width="64" height="64" fill="${P.plum}"/>${glyph(0.56)}`)
  return files
}

async function writeSet(dirName, files) {
  const dir = join(conceptsDir, dirName)
  await mkdir(dir, { recursive: true })
  for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content)
}

async function main() {
  await mkdir(join(publicDir, 'icons'), { recursive: true })

  await writeSet('official', await officialFiles())
  for (const key of ['A', 'B', 'C']) await writeSet(`concept-${key.toLowerCase()}`, altFiles(key))

  // The official logo drives favicon and PWA icons
  const o = join(conceptsDir, 'official')
  await copyFile(join(o, 'favicon.svg'), join(publicDir, 'favicon.svg'))
  const raster = async (src, out, size) =>
    sharp(src, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toFile(join(publicDir, 'icons', out))
  await raster(join(o, 'pwa-icon.svg'), 'icon-192.png', 192)
  await raster(join(o, 'pwa-icon.svg'), 'icon-512.png', 512)
  await raster(join(o, 'pwa-maskable.svg'), 'maskable-512.png', 512)
  await raster(join(o, 'apple-touch.svg'), 'apple-touch-icon.png', 180)
  await raster(join(o, 'favicon.svg'), 'favicon-32.png', 32)
  console.log('Brand assets and icons generated')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
