import { isDay, monthAt, MONTHS, type DateOrder } from '../../core/date-order.js'
import type { Detector } from './types.js'

interface ParsedDate {
  y: number
  m: number
  d: number
  sep: string
  order: 'dmy' | 'mdy' | 'ymd'
  pad: boolean
  yy?: boolean
  name?: MonthName
}

interface MonthName {
  full: boolean
  sept: boolean
  cased: 'upper' | 'lower' | 'title'
  dot: string
  comma: string
}

interface DateParser {
  regex: RegExp
  parse(s: string): ParsedDate | null
  format(d: ParsedDate, ctx: ParsedDate): string
}

type StepKind = 'day' | 'week' | 'month' | 'year'

const _PAD2 = (n: number) => String(n).padStart(2, '0')

function _real(p: ParsedDate): ParsedDate | null {
  return isDay(String(p.d), String(p.m), String(p.y)) ? p : null
}

const _year = (raw = '') => (raw.length === 2 ? 2000 + Number(raw) : Number(raw))
const _shownYear = (d: ParsedDate, ctx: ParsedDate) => (ctx.yy ? _PAD2(d.y % 100) : String(d.y))

const DMY: DateParser = {
  regex: /^(\d{1,2})([\-/.])(\d{1,2})\2(\d{4}|\d{2})$/,
  parse(s) {
    const m = s.match(DMY.regex)
    if (!m) return null
    const d = Number(m[1]),
      mo = Number(m[3])
    return _real({
      y: _year(m[4]),
      m: mo,
      d,
      sep: m[2] ?? '',
      order: 'dmy',
      pad: (m[1] ?? '').length === 2,
      yy: m[4]?.length === 2,
    })
  },
  format(d, ctx) {
    const day = ctx.pad ? _PAD2(d.d) : String(d.d)
    const month = ctx.pad ? _PAD2(d.m) : String(d.m)
    return `${day}${ctx.sep}${month}${ctx.sep}${_shownYear(d, ctx)}`
  },
}

const MDY: DateParser = {
  regex: /^(\d{1,2})([\-/.])(\d{1,2})\2(\d{4}|\d{2})$/,
  parse(s) {
    const m = s.match(MDY.regex)
    if (!m) return null
    const mo = Number(m[1]),
      d = Number(m[3])
    return _real({
      y: _year(m[4]),
      m: mo,
      d,
      sep: m[2] ?? '',
      order: 'mdy',
      pad: (m[1] ?? '').length === 2,
      yy: m[4]?.length === 2,
    })
  },
  format(d, ctx) {
    const day = ctx.pad ? _PAD2(d.d) : String(d.d)
    const month = ctx.pad ? _PAD2(d.m) : String(d.m)
    return `${month}${ctx.sep}${day}${ctx.sep}${_shownYear(d, ctx)}`
  },
}

function _monthName(typed: string, dot = '', comma = ''): MonthName | null {
  const t = typed.toLowerCase()
  if (t.length < 3) return null
  const cased = typed === typed.toUpperCase() ? 'upper' : typed === t ? 'lower' : 'title'
  return { full: t.length > 3 && t !== 'sept', sept: t === 'sept', cased, dot, comma }
}

function _shownMonth(m: number, name: MonthName): string {
  const full = MONTHS[m - 1] ?? ''
  const word = name.full ? full : m === 9 && name.sept ? 'sept' : full.slice(0, 3)
  if (name.cased === 'upper') return word.toUpperCase()
  if (name.cased === 'lower') return word
  return word.charAt(0).toUpperCase() + word.slice(1)
}

const NAMED: DateParser = {
  regex: /^(?:(\d{1,2})([ -])([a-z]+)\2(\d{4}|\d{2})|([a-z]+)(\.?) (\d{1,2})(,?) (\d{4}|\d{2}))$/i,
  parse(s) {
    const m = s.match(NAMED.regex)
    if (!m) return null
    const dayFirst = m[1] !== undefined
    const [day = '', typed = '', year = ''] = dayFirst ? [m[1], m[3], m[4]] : [m[7], m[5], m[9]]
    const at = monthAt(typed)
    const name = _monthName(typed, m[6], m[8])
    if (at < 0 || !name) return null
    return _real({
      y: _year(year),
      m: at + 1,
      d: Number(day),
      sep: m[2] ?? ' ',
      order: dayFirst ? 'dmy' : 'mdy',
      pad: day.startsWith('0'),
      yy: year.length === 2,
      name,
    })
  },
  format(d, ctx) {
    const day = ctx.pad ? _PAD2(d.d) : String(d.d)
    const year = _shownYear(d, ctx)
    const name = ctx.name
    if (!name) throw new Error('Named date has no month name')
    const month = _shownMonth(d.m, name)
    return ctx.order === 'dmy'
      ? `${day}${ctx.sep}${month}${ctx.sep}${year}`
      : `${month}${name.dot} ${day}${name.comma} ${year}`
  },
}

const YMD: DateParser = {
  regex: /^(\d{4})-(\d{1,2})-(\d{1,2})$/,
  parse(s) {
    const m = s.match(YMD.regex)
    if (!m) return null
    return {
      y: Number(m[1]),
      m: Number(m[2]),
      d: Number(m[3]),
      sep: '-',
      order: 'ymd',
      pad: (m[2] ?? '').length === 2,
    }
  },
  format(d, ctx) {
    const month = ctx.pad ? _PAD2(d.m) : String(d.m)
    const day = ctx.pad ? _PAD2(d.d) : String(d.d)
    return `${d.y}-${month}-${day}`
  },
}

const SLASHED: DateParser = {
  regex: /^(?:(\d{1,2})\/([a-z]+)|([a-z]+)\/(\d{1,2}))\/(\d{4}|\d{2})$/i,
  parse(s) {
    const m = s.match(SLASHED.regex)
    if (!m) return null
    const dayFirst = m[1] !== undefined
    const [day = '', typed = ''] = dayFirst ? [m[1], m[2]] : [m[4], m[3]]
    const year = m[5] ?? ''
    const at = monthAt(typed)
    const name = _monthName(typed)
    if (at < 0 || !name) return null
    return _real({
      y: _year(year),
      m: at + 1,
      d: Number(day),
      sep: '/',
      order: dayFirst ? 'dmy' : 'mdy',
      pad: day.startsWith('0'),
      yy: year.length === 2,
      name,
    })
  },
  format(d, ctx) {
    const day = ctx.pad ? _PAD2(d.d) : String(d.d)
    const name = ctx.name
    if (!name) throw new Error('Slashed date has no month name')
    const month = _shownMonth(d.m, name)
    const year = _shownYear(d, ctx)
    return ctx.order === 'dmy' ? `${day}/${month}/${year}` : `${month}/${day}/${year}`
  },
}

const PARSERS: Record<DateOrder, DateParser[]> = {
  dmy: [YMD, DMY, MDY, NAMED, SLASHED],
  mdy: [YMD, MDY, DMY, NAMED, SLASHED],
}

function _parseAll(vals: readonly string[], parser: DateParser): ParsedDate[] | null {
  const parsed: ParsedDate[] = []
  for (const v of vals) {
    const p = parser.parse(String(v))
    if (!p) return null
    parsed.push(p)
  }
  return parsed
}

const DAY_MS = 86_400_000

function _toUTC(d: ParsedDate): number {
  return Date.UTC(d.y, d.m - 1, d.d)
}

function _classifyStep(dates: readonly ParsedDate[]): { kind: StepKind; step: number } | null {
  if (dates.length < 2) return null
  const first = dates[0]
  if (!first) return null

  const sameDay = dates.every((d) => d.d === first.d)
  if (sameDay) {
    const monthDiffs: number[] = []
    for (let i = 1; i < dates.length; i++) {
      const cur = dates[i]
      const prev = dates[i - 1]
      if (!cur || !prev) return null
      monthDiffs.push((cur.y - prev.y) * 12 + (cur.m - prev.m))
    }
    const stepM = monthDiffs[0] ?? 0
    if (monthDiffs.every((d) => d === stepM) && stepM !== 0) {
      if (stepM % 12 === 0) return { kind: 'year', step: stepM / 12 }
      return { kind: 'month', step: stepM }
    }
  }

  const dayDiffs: number[] = []
  for (let i = 1; i < dates.length; i++) {
    const current = dates[i]
    const previous = dates[i - 1]
    if (!current || !previous) return null
    dayDiffs.push((_toUTC(current) - _toUTC(previous)) / DAY_MS)
  }
  const stepD = dayDiffs[0] ?? 0
  if (!dayDiffs.every((d) => d === stepD)) return null
  if (stepD === 0) return null
  if (stepD % 7 === 0) return { kind: 'week', step: stepD / 7 }
  return { kind: 'day', step: stepD }
}

function _stepDate(base: ParsedDate, kind: StepKind, n: number): ParsedDate {
  if (kind === 'day' || kind === 'week') {
    const ms = (kind === 'week' ? 7 : 1) * n * DAY_MS
    const dt = new Date(_toUTC(base) + ms)
    return { ...base, y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }
  }
  if (kind === 'month') {
    const total = base.y * 12 + (base.m - 1) + n
    const y = Math.floor(total / 12),
      m = (((total % 12) + 12) % 12) + 1
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
    return { ...base, y, m, d: Math.min(base.d, lastDay) }
  }
  if (kind === 'year') {
    const y = base.y + n
    const lastDay = new Date(Date.UTC(y, base.m, 0)).getUTCDate()
    return { ...base, y, d: Math.min(base.d, lastDay) }
  }
  return base
}

export const dateDetector: Detector = {
  detect(values, order = 'mdy') {
    for (const parser of PARSERS[order]) {
      const dates = _parseAll(values, parser)
      if (!dates) continue
      const step = _classifyStep(dates)
      if (!step) {
        if (dates.length === 1) {
          const only = dates[0]
          if (!only) return null
          return {
            kind: 'date',
            confidence: 0.9,
            next(offset, dir = 1) {
              const next = _stepDate(only, 'day', dir * offset)
              return parser.format(next, only)
            },
          }
        }
        return null
      }
      const anchorFwd = dates[dates.length - 1]
      const anchorBack = dates[0]
      if (!anchorFwd || !anchorBack) return null
      const sign = step.step >= 0 ? 1 : -1
      return {
        kind: 'date',
        confidence: 0.95,
        _meta: step,
        next(offset, dir = 1) {
          const a = dir > 0 ? anchorFwd : anchorBack
          const next = _stepDate(a, step.kind, dir * offset * Math.abs(step.step) * sign)
          return parser.format(next, a)
        },
      }
    }
    return null
  },
}
