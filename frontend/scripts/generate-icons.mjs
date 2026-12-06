// Generates the NafaFlow brand assets (SVG) and rasterises the PWA icons with sharp.
//  - "official": the supplied wave-and-arrow logo, redrawn as vector (default, drives favicon + PWA icons)
//  - concept-a/b/c: the three alternative concepts from the first brand exploration, recoloured to the new palette
// The wordmark is Montserrat SemiBold (SIL OFL) converted to outlines so SVGs never depend on installed fonts.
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
// Official mark. Drawn in a 125 x 90 box; its visual bounds are about x 9..114, y 6..76.
// One continuous plum stroke: a loop on the left, a diagonal fall, a valley, then a rise into an arrow.
// A Pale Pink ribbon trails the rising strand.
const OFFICIAL_BOUNDS = { x: 9, y: 6, w: 105, h: 70 }
function officialMark({ stroke, ribbon, ribbonOpacity = 1, weight = 10 }) {
  const end = { x: 103, y: 31 } // end of the stroke, centre of the arrowhead base
  const u = { x: 0.316, y: -0.949 } // direction of travel at the end
  const p = { x: 0.949, y: 0.316 } // perpendicular
  const tip = { x: end.x + u.x * 17, y: end.y + u.y * 17 }
  const hw = 11.5
  const a = { x: end.x + p.x * hw, y: end.y + p.y * hw }
  const b = { x: end.x - p.x * hw, y: end.y - p.y * hw }
  const arrow = `M${r(tip.x)} ${r(tip.y)}L${r(a.x)} ${r(a.y)}L${r(b.x)} ${r(b.y)}Z`
  return `
  <path d="M63 47C65 60 69 64 79 64C91 64 97 44 101 30" transform="translate(-6 -6)" stroke="${ribbon}" stroke-opacity="${ribbonOpacity}" stroke-width="${weight - 3}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M44 64C26 72 12 56 16 40C20 22 42 14 52 32C60 46 62 66 76 69C92 71 98 46 103 32" stroke="${stroke}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="${arrow}" fill="${stroke}" stroke="${stroke}" stroke-width="3" stroke-linejoin="round"/>`
}
// Places a mark body so its visual bounds start at (x, y) and are `width` wide. Returns { svg, height }.
function placeOfficial(body, x, y, width) {
  const s = width / OFFICIAL_BOUNDS.w
  return { svg: group(body, `translate(${r(x - OFFICIAL_BOUNDS.x * s)} ${r(y - OFFICIAL_BOUNDS.y * s)}) scale(${r(s * 1000) / 1000})`), height: OFFICIAL_BOUNDS.h * s }
}

const officialThemes = {
  light: { stroke: P.plum, ribbon: P.pink, wordmark: P.plum },
  dark: { stroke: P.porcelain, ribbon: P.pink, wordmark: P.porcelain },
  mono: { stroke: P.plum, ribbon: P.plum, ribbonOpacity: 0.28, wordmark: P.plum },
}

function officialFiles() {
  const files = {}
  const MARK_W = 88
  const FONT = 58
  const GAP = 16
  const PAD = 3
  const word = textOutline('NafaFlow', FONT)
  const capH = FONT * (font.tables.os2.sCapHeight / font.unitsPerEm)
  const markH = (OFFICIAL_BOUNDS.h * MARK_W) / OFFICIAL_BOUNDS.w
  const H = Math.round(markH + PAD * 2)
  const W = Math.round(PAD + MARK_W + GAP + word.width + PAD)
  const baseline = PAD + markH / 2 + capH / 2

  for (const [name, t] of Object.entries(officialThemes)) {
    const suffix = name === 'light' ? '' : `-${name}`
    const body = officialMark(t)
    const placed = placeOfficial(body, PAD, PAD, MARK_W)
    const wm = wordmarkPath('NafaFlow', FONT, PAD + MARK_W + GAP, baseline, t.wordmark)
    files[`horizontal${suffix}.svg`] = svg(`0 0 ${W} ${H}`, placed.svg + wm.svg, 'role="img" aria-label="NafaFlow"')
    files[`mark${suffix}.svg`] = svg('0 0 105 70', placeOfficial(body, 0, 0, 105).svg, 'role="img" aria-label="NafaFlow mark"')
  }
  files['mark-light.svg'] = files['mark.svg']

  // Stacked lockup: mark above, wordmark centred below
  for (const name of ['light', 'dark']) {
    const t = officialThemes[name]
    const size = 44
    const SW = Math.ceil(textOutline('NafaFlow', size).width + 24)
    const stackMarkW = 120
    const m = placeOfficial(officialMark(t), (SW - stackMarkW) / 2, 6, stackMarkW)
    const cap = size * (font.tables.os2.sCapHeight / font.unitsPerEm)
    const baseY = 6 + m.height + 20 + cap
    const wm = wordmarkPath('NafaFlow', size, SW / 2, baseY, t.wordmark, 'middle')
    files[name === 'light' ? 'wordmark.svg' : 'wordmark-dark.svg'] = svg(`0 0 ${SW} ${Math.ceil(baseY + 10)}`, m.svg + wm.svg, 'role="img" aria-label="NafaFlow"')
  }

  // Favicon / app icon: plum tile with a Pale Pink halo, porcelain mark (heavier stroke so it survives 16px)
  const tileMark = (width, weight) => placeOfficial(officialMark({ stroke: P.porcelain, ribbon: P.pink, weight }), 0, 0, width)
  const fav = tileMark(40, 13)
  const favX = (64 - 40) / 2
  const favY = (64 - fav.height) / 2
  files['favicon.svg'] = svg(
    '0 0 64 64',
    `<rect x="1.5" y="1.5" width="61" height="61" rx="15" fill="${P.plum}" stroke="${P.pink}" stroke-width="3"/>` +
      group(fav.svg, `translate(${r(favX)} ${r(favY)})`),
    'role="img" aria-label="NafaFlow"',
  )

  // PWA icons: full-bleed plum; "any" icon is generous, maskable keeps the glyph inside the 80% safe zone
  const pwa = (width) => {
    const m = tileMark(width, 11)
    return group(m.svg, `translate(${r((64 - width) / 2)} ${r((64 - m.height) / 2)})`)
  }
  files['pwa-icon.svg'] = svg('0 0 64 64', `<rect width="64" height="64" fill="${P.plum}"/>${pwa(42)}`)
  files['pwa-maskable.svg'] = svg('0 0 64 64', `<rect width="64" height="64" fill="${P.plum}"/>${pwa(33)}`)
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

  await writeSet('official', officialFiles())
  for (const key of ['A', 'B', 'C']) await writeSet(`concept-${key.toLowerCase()}`, altFiles(key))

  // The official logo drives favicon and PWA icons
  const o = join(conceptsDir, 'official')
  await copyFile(join(o, 'favicon.svg'), join(publicDir, 'favicon.svg'))
  const raster = async (src, out, size) =>
    sharp(src, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toFile(join(publicDir, 'icons', out))
  await raster(join(o, 'pwa-icon.svg'), 'icon-192.png', 192)
  await raster(join(o, 'pwa-icon.svg'), 'icon-512.png', 512)
  await raster(join(o, 'pwa-maskable.svg'), 'maskable-512.png', 512)
  await raster(join(o, 'pwa-icon.svg'), 'apple-touch-icon.png', 180)
  await raster(join(o, 'favicon.svg'), 'favicon-32.png', 32)
  console.log('Brand assets and icons generated')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
