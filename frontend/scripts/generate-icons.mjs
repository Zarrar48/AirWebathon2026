// Generates the three NafaFlow brand concepts (SVG) and rasterises PWA icons with sharp.
// Run: npm run icons
import { mkdir, writeFile, copyFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const conceptsDir = join(root, 'src/assets/brand/concepts')
const publicDir = join(root, 'public')

// Palette (exact source values plus derived ink/action)
const P = {
  porcelain: '#F9F5F6',
  blush: '#F8E8EE',
  accent: '#FDCEDF',
  rose: '#F2BED1',
  ink: '#482737',
  action: '#753D58',
}

const svg = (viewBox, body, extra = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" fill="none" ${extra}>${body}</svg>\n`

// Marks are drawn in a 64x64 box. `c` selects the colour treatment.
const themes = {
  light: { stroke: P.ink, fill: P.blush, hi: P.action, dot: P.accent },
  dark: { stroke: P.porcelain, fill: 'none', hi: P.accent, dot: P.rose },
  mono: { stroke: P.ink, fill: 'none', hi: P.ink, dot: 'none' },
}

const marks = {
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
  <circle cx="14" cy="56" r="0" fill="${t.dot}"/>
  <circle cx="53" cy="49" r="4.5" fill="${t.dot}" stroke="${t.hi}" stroke-width="2.4"/>`,

  // C: open time dial with an opportunity arrow leaving the gap
  C: (t) => `
  <path d="M53.25 26.31A22 22 0 1 1 37.69 10.75" stroke="${t.stroke}" stroke-width="4.5" stroke-linecap="round"/>
  <path d="M32 33V21M32 33l8 5" stroke="${t.stroke}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M40 24l16-16M44 8h12v12" stroke="${t.hi}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="32" cy="32" r="3.2" fill="${t.dot === 'none' ? t.stroke : t.dot}" stroke="${t.hi}" stroke-width="2"/>`,
}

// Favicon: bold, simplified glyph on a plum tile, legible at 16px
const favicons = {
  A: `<rect width="64" height="64" rx="14" fill="${P.action}"/>
  <path d="M20 8v9M44 8v9" stroke="${P.accent}" stroke-width="5" stroke-linecap="round"/>
  <path d="M14 48l14-14 8 7 16-17M40 24h12v12" stroke="${P.porcelain}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
  B: `<rect width="64" height="64" rx="14" fill="${P.action}"/>
  <path d="M15 50V14l22 36V14M37 14h13M37 32h10" stroke="${P.porcelain}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="52" cy="50" r="4" fill="${P.accent}"/>`,
  C: `<rect width="64" height="64" rx="14" fill="${P.action}"/>
  <path d="M51 28A20 20 0 1 1 36 12" stroke="${P.porcelain}" stroke-width="6" stroke-linecap="round"/>
  <path d="M34 34l17-17M40 16h11v11" stroke="${P.accent}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
}

const font = "font-family=\"'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif\""
const wordmarkText = (x, y, size, nafa, flow, anchor = 'start') =>
  `<text x="${x}" y="${y}" ${font} font-size="${size}" font-weight="600" letter-spacing="-0.5" text-anchor="${anchor}"><tspan fill="${nafa}">Nafa</tspan><tspan fill="${flow}">Flow</tspan></text>`

const group = (inner, transform) => `<g transform="${transform}">${inner}</g>`

function variantsFor(key) {
  const files = {}
  const light = marks[key](themes.light)
  const dark = marks[key](themes.dark)
  const mono = marks[key](themes.mono)

  files['mark.svg'] = svg('0 0 64 64', light, 'role="img" aria-label="NafaFlow mark"')
  files['mark-light.svg'] = files['mark.svg']
  files['mark-dark.svg'] = svg('0 0 64 64', dark, 'role="img" aria-label="NafaFlow mark"')
  files['mark-mono.svg'] = svg('0 0 64 64', mono, 'role="img" aria-label="NafaFlow mark"')

  files['horizontal.svg'] = svg(
    '0 0 236 64',
    light + wordmarkText(76, 43, 34, P.ink, P.action),
    'role="img" aria-label="NafaFlow"',
  )
  files['horizontal-dark.svg'] = svg(
    '0 0 236 64',
    dark + wordmarkText(76, 43, 34, P.porcelain, P.accent),
    'role="img" aria-label="NafaFlow"',
  )
  files['horizontal-mono.svg'] = svg(
    '0 0 236 64',
    mono + wordmarkText(76, 43, 34, P.ink, P.ink),
    'role="img" aria-label="NafaFlow"',
  )
  files['wordmark.svg'] = svg(
    '0 0 180 120',
    group(light, 'translate(58 0)') + wordmarkText(90, 108, 30, P.ink, P.action, 'middle'),
    'role="img" aria-label="NafaFlow"',
  )
  files['wordmark-dark.svg'] = svg(
    '0 0 180 120',
    group(dark, 'translate(58 0)') + wordmarkText(90, 108, 30, P.porcelain, P.accent, 'middle'),
    'role="img" aria-label="NafaFlow"',
  )

  files['favicon.svg'] = svg('0 0 64 64', favicons[key], 'role="img" aria-label="NafaFlow"')

  // PWA icon: full-bleed plum; mark centred. Maskable keeps the glyph inside the 80% safe zone.
  const pwaGlyph = (scale) => {
    const s = scale
    const off = (64 - 64 * s) / 2
    return group(marks[key](themes.dark), `translate(${off} ${off}) scale(${s})`)
  }
  files['pwa-icon.svg'] = svg('0 0 64 64', `<rect width="64" height="64" fill="${P.action}"/>${pwaGlyph(0.72)}`)
  files['pwa-maskable.svg'] = svg('0 0 64 64', `<rect width="64" height="64" fill="${P.action}"/>${pwaGlyph(0.56)}`)
  return files
}

async function main() {
  await mkdir(publicDir, { recursive: true })
  await mkdir(join(publicDir, 'icons'), { recursive: true })

  for (const key of ['A', 'B', 'C']) {
    const dir = join(conceptsDir, `concept-${key.toLowerCase()}`)
    await mkdir(dir, { recursive: true })
    const files = variantsFor(key)
    for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content)
  }

  // Default concept A drives favicon and PWA icons
  const a = join(conceptsDir, 'concept-a')
  await copyFile(join(a, 'favicon.svg'), join(publicDir, 'favicon.svg'))
  const raster = async (src, out, size) =>
    sharp(src, { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toFile(join(publicDir, 'icons', out))
  await raster(join(a, 'pwa-icon.svg'), 'icon-192.png', 192)
  await raster(join(a, 'pwa-icon.svg'), 'icon-512.png', 512)
  await raster(join(a, 'pwa-maskable.svg'), 'maskable-512.png', 512)
  await raster(join(a, 'pwa-icon.svg'), 'apple-touch-icon.png', 180)
  await raster(join(a, 'favicon.svg'), 'favicon-32.png', 32)
  console.log('Brand concepts and icons generated')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
