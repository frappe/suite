export const APP_ICON_NAMES = ['writer', 'sheets', 'slides', 'draw'] as const

export type AppIconName = (typeof APP_ICON_NAMES)[number]

export type Hue = 'blue' | 'green' | 'amber' | 'pink'

export type IconTheme = 'light' | 'dark'

type Fill = 'surface' | 'band' | 'accent'

type Role = Fill | 'line'

type Shape =
  | { tag: 'path'; d: string }
  | { tag: 'rect'; x: number; y: number; width: number; height: number; rx: number }

interface Layer {
  shape: Shape
  fill?: Fill
  line?: true
}

interface Glyph {
  hue: Hue
  layers: readonly Layer[]
}

export const ESPRESSO: Record<Hue, Record<100 | 200 | 500 | 800, string>> = {
  blue: {
    100: 'oklch(0.96 0.021 241.348)',
    200: 'oklch(0.925 0.039 243.489)',
    500: 'oklch(0.641 0.186 251.565)',
    800: 'oklch(0.477 0.149 253.403)',
  },
  green: {
    100: 'oklch(0.965 0.03 155.987)',
    200: 'oklch(0.908 0.07 154.3)',
    500: 'oklch(0.67 0.124 159.024)',
    800: 'oklch(0.425 0.101 155.32)',
  },
  amber: {
    100: 'oklch(0.967 0.045 91.733)',
    200: 'oklch(0.936 0.056 93.962)',
    500: 'oklch(0.723 0.152 71.82)',
    800: 'oklch(0.472 0.124 46.689)',
  },
  pink: {
    100: 'oklch(0.952 0.028 340.005)',
    200: 'oklch(0.916 0.058 339.586)',
    500: 'oklch(0.649 0.209 347.455)',
    800: 'oklch(0.408 0.155 348.063)',
  },
}

export const ESPRESSO_DARK: Record<Hue, Record<200 | 500 | 800 | 900, string>> = {
  blue: {
    200: 'oklch(0.777 0.112 244.656)',
    500: 'oklch(0.538 0.154 253.819)',
    800: 'oklch(0.327 0.098 254.426)',
    900: 'oklch(0.305 0.092 256.675)',
  },
  green: {
    200: 'oklch(0.766 0.089 162.244)',
    500: 'oklch(0.506 0.118 155.358)',
    800: 'oklch(0.337 0.071 158.636)',
    900: 'oklch(0.295 0.057 157.43)',
  },
  amber: {
    200: 'oklch(0.763 0.137 69.783)',
    500: 'oklch(0.566 0.133 56.68)',
    800: 'oklch(0.35 0.081 54.632)',
    900: 'oklch(0.303 0.062 60.12)',
  },
  pink: {
    200: 'oklch(0.726 0.166 344.979)',
    500: 'oklch(0.529 0.168 347.529)',
    800: 'oklch(0.333 0.107 348.623)',
    900: 'oklch(0.274 0.081 346.993)',
  },
}

function palette(hue: Hue, theme: IconTheme): Record<Role, string> {
  if (theme === 'dark') {
    const ramp = ESPRESSO_DARK[hue]
    return { surface: ramp[900], band: ramp[800], accent: ramp[500], line: ramp[200] }
  }
  const ramp = ESPRESSO[hue]
  return { surface: ramp[100], band: ramp[200], accent: ramp[500], line: ramp[800] }
}

const path = (d: string): Shape => ({ tag: 'path', d })
const rect = (x: number, y: number, width: number, height: number, rx: number): Shape => ({
  tag: 'rect',
  x,
  y,
  width,
  height,
  rx,
})

const SHEET = path(
  'M14 2H6.5A2.5 2.5 0 0 0 4 4.5v15A2.5 2.5 0 0 0 6.5 22h11a2.5 2.5 0 0 0 2.5-2.5V8Z',
)
const SQUARE = rect(3, 3, 18, 18, 2.5)

const GLYPHS: Record<AppIconName, Glyph> = {
  writer: {
    hue: 'blue',
    layers: [
      { shape: SHEET, fill: 'surface', line: true },
      { shape: path('M14 2v3.5A2.5 2.5 0 0 0 16.5 8H20Z'), fill: 'band' },
      { shape: path('M14 2v3.5A2.5 2.5 0 0 0 16.5 8H20'), line: true },
      { shape: rect(7.5, 10.5, 6, 2.5, 1), fill: 'accent' },
      { shape: path('M7.75 15.25h8.5M7.75 18.25h5.5'), line: true },
    ],
  },
  sheets: {
    hue: 'green',
    layers: [
      { shape: SQUARE, fill: 'surface' },
      { shape: path('M3 5.5A2.5 2.5 0 0 1 5.5 3h13A2.5 2.5 0 0 1 21 5.5V9H3Z'), fill: 'band' },
      { shape: SQUARE, line: true },
      { shape: path('M3 9h18M3 15h18M9 9v12'), line: true },
    ],
  },
  slides: {
    hue: 'amber',
    layers: [
      { shape: path('M2 3h20'), line: true },
      {
        shape: path('M3 3h18v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 14Z'),
        fill: 'surface',
        line: true,
      },
      { shape: path('m7.75 21.5 4.25-5 4.25 5'), line: true },
      { shape: path('M8 13v-2.5M12 13V7.5M16 13v-1.5'), line: true },
    ],
  },
  draw: {
    hue: 'pink',
    layers: [
      { shape: SQUARE, fill: 'surface', line: true },
      {
        shape: path('M7.6 17c2.1-6 4.3-9.4 6-9.4 2.5 0 .9 6 0 8.1-.4 1.3 1.3 1.3 3-.4'),
        line: true,
      },
    ],
  },
}

type GlyphAttrs = Record<string, string | number>

export interface GlyphElement {
  tag: Shape['tag']
  attrs: GlyphAttrs
}

const GLYPH_PAINT = {
  fill: 'none',
  'stroke-width': 1.5,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
} as const

export const GLYPH_SVG_ATTRS = { viewBox: '0 0 24 24', ...GLYPH_PAINT } as const

interface PaintOptions {
  theme?: IconTheme
}

export function glyphElements(
  name: AppIconName,
  { theme = 'light' }: PaintOptions = {},
): GlyphElement[] {
  const { hue, layers } = GLYPHS[name]
  const paint = palette(hue, theme)
  return layers.map(({ shape, fill, line }) => {
    const { tag, ...geometry } = shape
    const fillPaint: GlyphAttrs = fill ? { fill: paint[fill] } : {}
    const stroke = line ? paint.line : 'none'
    return { tag, attrs: { ...geometry, ...fillPaint, stroke } }
  })
}

function attributes(attrs: Readonly<GlyphAttrs>): string {
  return Object.entries(attrs)
    .map(([key, value]) => ` ${key}="${value}"`)
    .join('')
}

function markup(elements: readonly GlyphElement[]): string {
  return elements.map(({ tag, attrs }) => `<${tag}${attributes(attrs)}/>`).join('')
}

const SVG_NS = 'http://www.w3.org/2000/svg'

export function appIconSvg(name: AppIconName, options: PaintOptions = {}): string {
  return `<svg xmlns="${SVG_NS}"${attributes(GLYPH_SVG_ATTRS)}>${markup(glyphElements(name, options))}</svg>`
}

const TILE_PATH =
  'M0 14.4C0 9.35953 0 6.83929 0.980941 4.91409C1.8438 3.22063 3.22063 1.8438 4.91409 0.980941C6.83929 0 9.35953 0 14.4 0H21.6C26.6405 0 29.1607 0 31.0859 0.980941C32.7794 1.8438 34.1562 3.22063 35.0191 4.91409C36 6.83929 36 9.35953 36 14.4V21.6C36 26.6405 36 29.1607 35.0191 31.0859C34.1562 32.7794 32.7794 34.1562 31.0859 35.0191C29.1607 36 26.6405 36 21.6 36H14.4C9.35953 36 6.83929 36 4.91409 35.0191C3.22063 34.1562 1.8438 32.7794 0.980941 31.0859C0 29.1607 0 26.6405 0 21.6V14.4Z'

export function appTileSvg(name: AppIconName): string {
  const { surface } = palette(GLYPHS[name].hue, 'light')
  return [
    `<svg xmlns="${SVG_NS}" viewBox="0 0 36 36" fill="none">`,
    `<path d="${TILE_PATH}" fill="${surface}"/>`,
    `<g transform="translate(6 6)"${attributes(GLYPH_PAINT)}>${markup(glyphElements(name))}</g>`,
    '</svg>',
  ].join('')
}

const ROLE_CLASS: Record<Role, string> = { surface: 's', band: 'b', accent: 'a', line: 'l' }

function schemeFollowingSvg(name: AppIconName): string {
  const { hue, layers } = GLYPHS[name]
  const elements = glyphElements(name).map(({ tag, attrs }, index) => {
    const { fill, line } = layers[index]!
    const roles = [fill, line && 'line'].filter((role): role is Role => Boolean(role))
    return { tag, attrs: { ...attrs, class: roles.map((role) => ROLE_CLASS[role]).join(' ') } }
  })
  const dark = palette(hue, 'dark')
  const rules = (['surface', 'band', 'accent'] as const)
    .map((role) => `.${ROLE_CLASS[role]}{fill:${dark[role]}}`)
    .concat(`.l{stroke:${dark.line}}`)
    .join('')
  const style = `<style>@media (prefers-color-scheme: dark){${rules}}</style>`
  return `<svg xmlns="${SVG_NS}"${attributes(GLYPH_SVG_ATTRS)}>${style}${markup(elements)}</svg>`
}

const faviconHrefs = new Map<string, string>()

export function appFaviconHref(name: AppIconName, theme?: IconTheme): string {
  const key = theme ? `${name}:${theme}` : name
  let href = faviconHrefs.get(key)
  if (!href) {
    const svg = theme ? appIconSvg(name, { theme }) : schemeFollowingSvg(name)
    href = `data:image/svg+xml,${encodeURIComponent(svg)}`
    faviconHrefs.set(key, href)
  }
  return href
}
