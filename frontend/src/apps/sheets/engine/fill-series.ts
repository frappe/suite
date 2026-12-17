import { namedDate, type DateOrder } from '../core/date-order.js'
import { cellId } from '../utils/cells.js'
import { displayNumber } from '../utils/format-number.js'
import { adjustFormula } from './formula-adjust.js'
import { dateDetector } from './patterns/date.js'
import { detectSeries, type Series } from './patterns/index.js'
import { timeDetector } from './patterns/time.js'
import type { Rect } from './types.js'

export type FillMode = 'auto' | 'series' | 'copy'

type Grid = readonly (readonly unknown[])[]
type Dated = readonly (readonly boolean[])[]
type FillOptions = { mode?: FillMode; order?: DateOrder; dated?: Dated }
export type IsDateAt = (r: number, c: number) => boolean

const SHORT_DATE = /^\d{1,2}([-/.])\d{1,2}\1(\d{2}|\d{4})$/
const BOOLEAN = /^(true|false)$/i
const LAKH = /^\d{1,2}(,\d{2})+,\d{3}$/
const SHOWN_NUMBER =
  /^(\(?)([-+]?)(\s*(?:[A-Z]{0,2}[$€£¥₹])?\s*)(\d[\d,]*)(?:\.(\d+))?(\s*[$€£¥₹]?\s*(%?))(\)?)$/
const LONE_KINDS: ReadonlySet<Series['kind']> = new Set([
  'date',
  'time',
  'named-sequence',
  'text-number',
])

const _isFormula = (v: unknown) => typeof v === 'string' && v.startsWith('=')
const _isBlank = (v: unknown) => v == null || String(v).trim() === ''
const _isNumber = (v: unknown) => !_isBlank(v) && !isNaN(Number(v))

function _shownNumber(v: unknown): number | null {
  if (_isNumber(v)) return Number(v)
  const s = String(v ?? '').trim()
  const m = SHOWN_NUMBER.exec(s)
  if (!m || Boolean(m[1]) !== Boolean(m[8])) return null
  const n = displayNumber(s.replace(/^\((.+)\)$/, '$1'))
  if (isNaN(n)) return null
  return m[1] ? -n : n
}

function _grouped(digits: string, lakh: boolean): string {
  if (!lakh) return digits.replace(/\B(?=(\d{3})+$)/g, ',')
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',')
  return head ? `${head},${digits.slice(-3)}` : digits
}

function _likeShown(template: unknown, value: number): number | string {
  const m = SHOWN_NUMBER.exec(String(template).trim())
  if (_isNumber(template) || !m) return value
  const [, paren, sign, before = '', int = '', places = '', after = '', percent] = m
  let digits = (Math.abs(value) * (percent ? 100 : 1)).toFixed(places.length)
  if (int.includes(',')) digits = digits.replace(/^\d+/, (d) => _grouped(d, LAKH.test(int)))
  const body = `${before}${digits}${after}`
  if (paren) return value < 0 ? `(${body})` : body
  return `${value < 0 ? '-' : sign === '+' ? '+' : ''}${body}`
}

function _trend(ys: readonly number[]) {
  const n = ys.length
  if (n === 1) return (t: number) => (ys[0] ?? 0) + t
  const mean = (n - 1) / 2
  const yMean = ys.reduce((a, b) => a + b, 0) / n
  let num = 0,
    den = 0
  ys.forEach((y, t) => {
    num += (t - mean) * (y - yMean)
    den += (t - mean) ** 2
  })
  return (t: number) => Number((yMean + (num / den) * (t - mean)).toPrecision(15))
}

function _shownNumberOrDate(s: string) {
  const t = s.trim()
  return (
    !isNaN(displayNumber(t.replace(/^\((.+)\)$/, '$1'))) ||
    SHORT_DATE.test(t) ||
    namedDate(t) !== null
  )
}

function _isText(v: unknown, order: DateOrder) {
  if (_isBlank(v) || _isFormula(v) || _isNumber(v)) return false
  const s = String(v).trim()
  return (
    !_shownNumberOrDate(s) &&
    !BOOLEAN.test(s) &&
    !timeDetector.detect([s]) &&
    !dateDetector.detect([s], order)
  )
}

const _hasText = (vals: readonly unknown[], order: DateOrder) => vals.some((v) => _isText(v, order))

function _loneSeries(v: unknown, order: DateOrder): Series | null {
  const s = String(v)
  const series = detectSeries([s], order)
  if (!series || !LONE_KINDS.has(series.kind)) return null
  return series.kind === 'date' || !_shownNumberOrDate(s) ? series : null
}

function _fillLone(
  v: unknown,
  count: number,
  dir: number,
  mode: FillMode,
  order: DateOrder,
  countNumbers: boolean,
  isDate = false,
) {
  let step: ((k: number) => unknown) | null = null
  if (mode !== 'copy' && !_isBlank(v) && !_isFormula(v)) {
    const n = _shownNumber(v)
    if (n !== null) {
      if (countNumbers || isDate || mode === 'series') step = (k) => _likeShown(v, n + dir * k)
    } else {
      const series = _loneSeries(v, order)
      if (series) step = (k) => series.next(k, dir)
    }
  }
  return Array.from({ length: count }, (_, off) => (step ? step(off + 1) : v))
}

function _fillRun(
  vals: readonly unknown[],
  count: number,
  dir: number,
  mode: FillMode,
  order: DateOrder,
  hasText = _hasText(vals, order),
  dated: readonly boolean[] = [],
) {
  const n = vals.length
  if (n === 1) return _fillLone(vals[0], count, dir, mode, order, hasText, dated[0])
  const series =
    mode === 'copy' || vals.some(_isFormula)
      ? null
      : detectSeries(
          vals.map((v) => (v == null ? '' : String(v))),
          order,
        )
  const runs = _numberRuns(mode !== 'copy' && hasText ? vals : [])
  return Array.from({ length: count }, (_, off) => {
    if (series) return series.next(off + 1, dir)
    const i = dir > 0 ? off % n : n - 1 - (off % n)
    const v = vals[i]
    const run = runs[i]
    if (!run) return v
    return _likeShown(v, run.at(run.pos + dir * (Math.floor(off / n) + 1) * run.len))
  })
}

function _numberRuns(vals: readonly unknown[]) {
  const nums = vals.map(_shownNumber)
  const runs: ({ at: (t: number) => number; pos: number; len: number } | undefined)[] = []
  for (let start = 0; start < nums.length;) {
    let end = start
    while (nums[end] != null) end++
    if (end === start) {
      start++
      continue
    }
    const ys = nums.slice(start, end).map(Number)
    const at = _trend(ys)
    for (let i = start; i < end; i++) runs[i] = { at, pos: i - start, len: end - start }
    start = end
  }
  return runs
}

export function computeFillDown(
  srcData: Grid,
  count: number,
  dir = 1,
  { mode = 'auto', order = 'mdy', dated = [] }: FillOptions = {},
): unknown[][] {
  const first = srcData[0]
  if (!first) throw new Error('Source grid is empty')
  const rowText = srcData.length === 1 ? _hasText(first, order) : undefined
  const cols = first.map((_, ci) =>
    _fillRun(
      srcData.map((row) => row[ci]),
      count,
      dir,
      mode,
      order,
      rowText,
      dated.map((row) => row[ci] ?? false),
    ),
  )
  return Array.from({ length: count }, (_, rOff) => cols.map((col) => col[rOff]))
}

export function computeFillRight(
  srcData: Grid,
  count: number,
  dir = 1,
  { mode = 'auto', order = 'mdy', dated = [] }: FillOptions = {},
): unknown[][] {
  const first = srcData[0]
  if (!first) throw new Error('Source grid is empty')
  const colText =
    first.length === 1
      ? _hasText(
          srcData.map((row) => row[0]),
          order,
        )
      : undefined
  return srcData.map((row, ri) => _fillRun(row, count, dir, mode, order, colText, dated[ri]))
}

export function planFill(
  src: Rect,
  total: Rect,
  inputAt: (r: number, c: number) => unknown,
  mode: FillMode = 'auto',
  order: DateOrder = 'mdy',
  isDateAt: IsDateAt = () => false,
) {
  const writes: Record<string, string> = {}
  const at = (r: number, c: number) => {
    const id = cellId(r, c)
    return id in writes ? writes[id] : inputAt(r, c)
  }
  const readGrid = (s: Rect) => {
    const data: unknown[][] = []
    for (let r = s.r0; r <= s.r1; r++) {
      const row: unknown[] = []
      for (let c = s.c0; c <= s.c1; c++) row.push(at(r, c))
      data.push(row)
    }
    return data
  }
  const datedIn = (s: Rect) => {
    const dated: boolean[][] = []
    for (let r = s.r0; r <= s.r1; r++) {
      const row: boolean[] = []
      for (let c = s.c0; c <= s.c1; c++) row.push(!(cellId(r, c) in writes) && isDateAt(r, c))
      dated.push(row)
    }
    return dated
  }
  const put = (r: number, c: number, val: unknown) => {
    writes[cellId(r, c)] = val == null ? '' : String(val)
  }
  const goDown = total.r1 > src.r1,
    goUp = total.r0 < src.r0
  const goRight = total.c1 > src.c1,
    goLeft = total.c0 < src.c0

  let workSrc = src
  const srcCols = src.c1 - src.c0 + 1
  if (goDown || goUp) {
    const srcRows = src.r1 - src.r0 + 1
    const count = goDown ? total.r1 - src.r1 : src.r0 - total.r0
    const dir = goDown ? 1 : -1
    const filled = computeFillDown(readGrid(src), count, dir, { mode, order, dated: datedIn(src) })
    filled.forEach((row, rOff) => {
      const r = goDown ? src.r1 + 1 + rOff : src.r0 - 1 - rOff
      row.forEach((val, cOff) => {
        if (typeof val === 'string' && val.startsWith('=')) {
          const srcRowOff =
            dir > 0 ? rOff % srcRows : (((srcRows - 1 - rOff) % srcRows) + srcRows) % srcRows
          val = adjustFormula(val, r - (src.r0 + srcRowOff), 0)
        }
        put(r, src.c0 + cOff, val)
      })
    })
    workSrc = {
      r0: Math.min(src.r0, total.r0),
      r1: Math.max(src.r1, total.r1),
      c0: src.c0,
      c1: src.c1,
    }
  }
  if (goRight || goLeft) {
    const count = goRight ? total.c1 - workSrc.c1 : workSrc.c0 - total.c0
    const dir = goRight ? 1 : -1
    const filled = computeFillRight(readGrid(workSrc), count, dir, {
      mode,
      order,
      dated: datedIn(workSrc),
    })
    filled.forEach((row, rOff) =>
      row.forEach((val, cOff) => {
        const c = goRight ? workSrc.c1 + 1 + cOff : workSrc.c0 - 1 - cOff
        if (typeof val === 'string' && val.startsWith('=')) {
          const srcColOff =
            dir > 0 ? cOff % srcCols : (((srcCols - 1 - cOff) % srcCols) + srcCols) % srcCols
          val = adjustFormula(val, 0, c - (workSrc.c0 + srcColOff))
        }
        put(workSrc.r0 + rOff, c, val)
      }),
    )
  }
  return writes
}

export function ctrlFillMode(
  src: Rect,
  total: Rect,
  inputAt: (r: number, c: number) => unknown,
  order: DateOrder = 'mdy',
  isDateAt: IsDateAt = () => false,
): FillMode {
  const auto = planFill(src, total, inputAt, 'auto', order, isDateAt)
  const copy = planFill(src, total, inputAt, 'copy', order, isDateAt)
  return Object.keys(auto).some((id) => auto[id] !== copy[id]) ? 'copy' : 'series'
}
