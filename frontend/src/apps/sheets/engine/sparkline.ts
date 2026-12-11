export type SparkType = 'line' | 'column'

export interface SparkSpec {
  __spark: true
  type: SparkType
  data: number[]
  color: string | null
}

export type SparkGeometry =
  | { kind: 'line'; points: { x: number; y: number }[] }
  | { kind: 'bars'; bars: { x: number; y: number; w: number; h: number; neg: boolean }[] }

const HEX_RE = /^#[0-9a-f]{3,8}$/i
const CSS_COLORS = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
    'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk ' +
    'crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki ' +
    'darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue ' +
    'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite ' +
    'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
    'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
    'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen ' +
    'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
    'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
    'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
    'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
    'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
    'steelblue tan teal thistle tomato transparent turquoise violet wheat white whitesmoke ' +
    'yellow yellowgreen'
  ).split(' '),
)

function _isColor(c: string): boolean {
  return HEX_RE.test(c) || CSS_COLORS.has(c.toLowerCase())
}

export function sparkType(v: unknown): SparkType {
  const t = String(v ?? '').toLowerCase()
  return t === 'column' ? 'column' : 'line'
}

export function sparkSpec(
  data: readonly unknown[] | null | undefined,
  type: unknown,
  color: unknown,
): SparkSpec {
  const nums = (data || [])
    .filter((v) => !(v == null || (typeof v === 'string' && v.trim() === '')))
    .map((v) => Number(v))
    .filter(Number.isFinite)
  const c = typeof color === 'string' ? color.trim() : ''
  return {
    __spark: true,
    type: sparkType(type),
    data: nums,
    color: _isColor(c) ? c : null,
  }
}

export function isSparkSpec(v: unknown): v is SparkSpec {
  return !!(v && typeof v === 'object' && '__spark' in v && v.__spark === true)
}

export function sparkGeometry(
  spec: SparkSpec | null | undefined,
  w: number,
  h: number,
  pad = 3,
): SparkGeometry | null {
  const data = spec?.data || []
  const pw = w - pad * 2
  const ph = h - pad * 2
  if (!data.length || pw <= 0 || ph <= 0) return null

  const min = Math.min(...data)
  const max = Math.max(...data)
  const span = max - min || 1
  const yOf = (v: number) => pad + (ph - ((v - min) / span) * ph)

  if (spec?.type === 'column') {
    const n = data.length
    const gap = n > 20 ? 0 : 1
    const bw = Math.max(1, (pw - gap * (n - 1)) / n)
    const baseY = yOf(min < 0 && max > 0 ? 0 : min)
    const bars = data.map((v, i) => {
      const bx = pad + i * (bw + gap)
      const vy = yOf(v)
      return {
        x: bx,
        y: Math.min(vy, baseY),
        w: bw,
        h: Math.max(1, Math.abs(vy - baseY)),
        neg: v < 0,
      }
    })
    return { kind: 'bars', bars }
  }

  const n = data.length
  const step = n > 1 ? pw / (n - 1) : 0
  const points = data.map((v, i) => ({ x: pad + i * step, y: yOf(v) }))
  return { kind: 'line', points }
}

const SPARK_RE =
  /^=\s*SPARKLINE\s*\(\s*(?:('(?:[^']|'')+'|[\p{Alphabetic}_][\p{Alphabetic}\p{N}_.]*)!)?\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?\s*(?:,\s*"([^"]*)"\s*)?(?:,\s*"([^"]*)"\s*)?\)\s*$/iu

function _colIndex(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export interface SparklineRef {
  sheet: string | null
  r0: number
  c0: number
  r1: number
  c1: number
  type: string | null
  color: string | null
}

export function parseSparkline(input: unknown): SparklineRef | null {
  const m = typeof input === 'string' ? SPARK_RE.exec(input) : null
  if (!m) return null
  const [, rawSheet, ca = '', ra = '', cb = ca, rb = ra, type, color] = m
  const sheet = rawSheet
    ? rawSheet.startsWith("'")
      ? rawSheet.slice(1, -1).replace(/''/g, "'")
      : rawSheet
    : null
  const c0 = _colIndex(ca),
    c1 = _colIndex(cb)
  const r0 = Number(ra) - 1,
    r1 = Number(rb) - 1
  return {
    sheet,
    r0: Math.min(r0, r1),
    c0: Math.min(c0, c1),
    r1: Math.max(r0, r1),
    c1: Math.max(c0, c1),
    type: type ?? null,
    color: color ?? null,
  }
}
