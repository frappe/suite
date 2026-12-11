import { dateSerial, swapDayMonth } from '../core/date-order.js'

export interface NumberFmt {
  type: string
  variant: string
  decimals: number | null
  pattern?: string
}

export function parseNumberFmt(fmt: unknown): NumberFmt {
  if (!fmt) return { type: '', variant: '', decimals: null }
  const s = String(fmt)
  if (s.startsWith('custom:'))
    return { type: 'custom', pattern: s.slice(7), variant: '', decimals: null }
  const parts = s.split(':')
  const [type = '', second = '', third = ''] = parts
  let variant = ''
  let decimals: number | null = null
  if (parts.length >= 3) {
    variant = second
    decimals = third !== '' ? parseInt(third, 10) : null
  } else if (parts.length === 2) {
    if (/^-?\d+$/.test(second)) decimals = parseInt(second, 10)
    else variant = second
  }
  if (Number.isNaN(decimals)) decimals = null
  return { type, variant, decimals }
}

export function buildNumberFmt(
  type: string,
  variant?: string | null,
  decimals?: number | null,
): string {
  if (!type) return ''
  const hasV = !!variant
  const hasD = decimals != null
  if (hasV && hasD) return `${type}:${variant}:${decimals}`
  if (hasV) return `${type}:${variant}`
  if (hasD) return `${type}:${decimals}`
  return type
}

const STEPPED = new Set(['number', 'currency', 'percentage'])
const GROUPED_CODE = /^#,##0(?:\.(0+))?$/

function _steppedCode(pattern: string, delta: number): string | null {
  const m = GROUPED_CODE.exec(pattern)
  if (!m) return null
  const from = m[1]?.length ?? 0
  const to = Math.max(0, Math.min(20, from + delta))
  return to === from ? null : `custom:#,##0${to ? '.' + '0'.repeat(to) : ''}`
}

export function steppedDecimals(
  numberFormat: unknown,
  shown: string,
  delta: number,
): string | null {
  const { type, variant, decimals, pattern } = parseNumberFmt(numberFormat)
  if (type === 'custom') return _steppedCode(pattern ?? '', delta)
  if (type && !STEPPED.has(type)) return null
  const from = decimals ?? /\.(\d+)/.exec(shown)?.[1]?.length ?? 0
  const to = Math.max(0, Math.min(20, from + delta))
  return to === from ? null : buildNumberFmt(type || 'number', variant, to)
}

export interface Currency {
  symbol: string
  locale: string
  defaultDecimals: number
}

const USD: Currency = { symbol: '$', locale: 'en-US', defaultDecimals: 2 }

export const CURRENCIES = new Map<string, Currency>(
  Object.entries({
    USD,
    EUR: { symbol: '€', locale: 'de-DE', defaultDecimals: 2 },
    GBP: { symbol: '£', locale: 'en-GB', defaultDecimals: 2 },
    INR: { symbol: '₹', locale: 'en-IN', defaultDecimals: 2 },
    JPY: { symbol: '¥', locale: 'ja-JP', defaultDecimals: 0 },
    CAD: { symbol: 'C$', locale: 'en-CA', defaultDecimals: 2 },
    AUD: { symbol: 'A$', locale: 'en-AU', defaultDecimals: 2 },
    CNY: { symbol: '¥', locale: 'zh-CN', defaultDecimals: 2 },
  }),
)

const NUMBER_LOCALES = new Map<string, string | undefined>(
  Object.entries({
    '': undefined,
    us: 'en-US',
    in: 'en-IN',
  }),
)

type DateTimeFormatters = Record<string, [locale: string, opts: Intl.DateTimeFormatOptions]>

const DATE_FORMATTERS = {
  dmy: ['en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }],
  mdy: ['en-US', { day: '2-digit', month: '2-digit', year: 'numeric' }],
  ymd: ['en-CA', { day: '2-digit', month: '2-digit', year: 'numeric' }],
  long: ['en-GB', { day: 'numeric', month: 'short', year: 'numeric' }],
  full: ['en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }],
} satisfies DateTimeFormatters

const TIME_FORMATTERS = {
  hm: ['en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }],
  hms: ['en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }],
  hm12: ['en-US', { hour: 'numeric', minute: '2-digit', hour12: true }],
  hms12: ['en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }],
} satisfies DateTimeFormatters

const _numberCache = new Map<string, Intl.NumberFormat>()
const _dateTimeCache = new Map<string, Intl.DateTimeFormat>()

function _numFmt(locale: string | undefined, decimals: number | null): Intl.NumberFormat {
  const key = `n|${locale ?? '_'}|${decimals ?? '_'}`
  let f = _numberCache.get(key)
  if (!f) {
    const opts =
      decimals == null
        ? undefined
        : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
    f = new Intl.NumberFormat(locale, opts)
    _numberCache.set(key, f)
  }
  return f
}

function _curFmt(locale: string, currency: string, decimals: number): Intl.NumberFormat {
  const key = `c|${locale}|${currency}|${decimals}`
  let f = _numberCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
    _numberCache.set(key, f)
  }
  return f
}

function _dtFmt(locale: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `d|${locale}|${JSON.stringify(opts)}`
  let f = _dateTimeCache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, opts)
    _dateTimeCache.set(key, f)
  }
  return f
}

function _orderedDate(variant: string, d: Date, isDayFirst: boolean): string | null {
  if (variant !== 'short' && variant !== 'padded') return null
  const width = variant === 'padded' ? 2 : 1
  const day = String(d.getDate()).padStart(width, '0')
  const month = String(d.getMonth() + 1).padStart(width, '0')
  return isDayFirst ? `${day}/${month}/${d.getFullYear()}` : `${month}/${day}/${d.getFullYear()}`
}

function _formatWith(map: DateTimeFormatters, variant: string | undefined, d: Date): string | null {
  const cfg = variant == null ? undefined : map[variant]
  if (!cfg) return null
  return _dtFmt(cfg[0], cfg[1]).format(d)
}

function _serialToDate(serial: number): Date | null {
  if (!isFinite(serial)) return null
  const days = Math.floor(serial)
  const secs = Math.round((serial - days) * 86400)
  return new Date(1899, 11, 30 + days, 0, 0, secs)
}

function _toDate(value: unknown, isDayFirst = false): Date | null {
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value
  if (typeof value === 'number') return _serialToDate(value)
  const s = String(value).trim()
  if (s === '') return null
  const n = displayNumber(s)
  if (!isNaN(n)) return _serialToDate(n)
  if (isDayFirst) return _toDate(swapDayMonth(s))
  let norm = s.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')
  if (/^\d{4}-\d{2}-\d{2}$/.test(norm)) norm += 'T00:00:00'
  let d = new Date(norm)
  if (isNaN(d.getTime())) d = new Date(s)
  return isNaN(d.getTime()) ? null : d
}

const DISPLAY_NUMBER =
  /^([-+]?)\s*(?:[A-Z]{0,2}[$€£¥₹])?\s*(\d[\d,]*(?:\.\d*)?|\.\d+)(?:[eE]([-+]?\d+))?\s*([$€£¥₹]?)\s*(%?)$/

export function displayNumber(value: unknown): number {
  if (typeof value === 'number') return value
  const m = DISPLAY_NUMBER.exec(String(value ?? '').trim())
  if (!m) return NaN
  const [, sign, digits = '', exp, , percent] = m
  const n = parseFloat(digits.replace(/,/g, '') + (exp ? `e${exp}` : ''))
  return (sign === '-' ? -n : n) / (percent ? 100 : 1)
}

export function dateSerialFromShown(shown: unknown, code: string | null | undefined): number {
  const c = String(code ?? '').replace(/"[^"]*"/g, '')
  if (!/[dy]/i.test(c) || /general/i.test(c)) return NaN
  const m =
    /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?)?$/i.exec(
      String(shown ?? '').trim(),
    )
  if (!m) return NaN
  const [a, b, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const lead = c.trim()[0]?.toLowerCase()
  const [y, mo, day] = lead === 'y' ? [a, b, d] : lead === 'd' ? [d, b, a] : [d, a, b]
  let h = Number(m[4] ?? 0)
  if (m[7]) h = (h % 12) + (/p/i.test(m[7]) ? 12 : 0)
  const secs = h * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)
  return dateSerial(y, mo, day) + secs / 86400
}

export function dateShownFromSerial(serial: number, code: string | null | undefined): string {
  const d = new Date(Math.round((Math.floor(serial) - 25569) * 86400000))
  if (isNaN(d.getTime())) return String(serial)
  const datePart =
    String(code ?? '')
      .replace(/"[^"]*"/g, '')
      .split(';')[0]
      ?.replace(/\[[^\]]*\]/g, '')
      .split(/\s*h/i)[0] ?? ''
  const pad = (n: number) => String(n).padStart(2, '0')
  const name = (opts: Intl.DateTimeFormatOptions) =>
    d.toLocaleString('en', { ...opts, timeZone: 'UTC' })
  const tokens = new Map<string, () => string>(
    Object.entries({
      yyyy: () => String(d.getUTCFullYear()),
      yy: () => pad(d.getUTCFullYear() % 100),
      mmmm: () => name({ month: 'long' }),
      mmm: () => name({ month: 'short' }),
      mm: () => pad(d.getUTCMonth() + 1),
      m: () => String(d.getUTCMonth() + 1),
      dddd: () => name({ weekday: 'long' }),
      ddd: () => name({ weekday: 'short' }),
      dd: () => pad(d.getUTCDate()),
      d: () => String(d.getUTCDate()),
    }),
  )
  return datePart.replace(/yyyy|yy|m{1,4}|d{1,4}/gi, (t) => tokens.get(t.toLowerCase())?.() ?? t)
}

const DATE_LIKE = new Set(['date', 'time', 'datetime'])

export function applyNumberFmt<T>(value: T, format: unknown, isDayFirst = false): T | string {
  if (!format) return value
  if (String(format).startsWith('custom:')) return applyCustomFmt(value, String(format).slice(7))
  const { type, variant, decimals } = parseNumberFmt(format)
  if (type === 'text') return value == null ? '' : String(value)
  const n = displayNumber(value)
  if (isNaN(n) && !DATE_LIKE.has(type)) return value
  if (type === 'number') {
    const loc = NUMBER_LOCALES.get(variant) !== undefined ? NUMBER_LOCALES.get(variant) : undefined
    return _numFmt(loc, decimals).format(n)
  }
  if (type === 'currency') {
    const known = CURRENCIES.get(variant)
    const code = known ? variant : 'USD'
    const cfg = known ?? USD
    const d = decimals ?? cfg.defaultDecimals
    return _curFmt(cfg.locale, code, d).format(n)
  }
  if (type === 'percentage') return (n * 100).toFixed(decimals ?? 2) + '%'
  if (type === 'date') {
    const d = _toDate(value, isDayFirst)
    if (!d) return value
    return (
      _orderedDate(variant, d, isDayFirst) ??
      _formatWith(DATE_FORMATTERS, variant || (isDayFirst ? 'dmy' : ''), d) ??
      d.toLocaleDateString()
    )
  }
  if (type === 'time') {
    const d = _toDate(value, isDayFirst)
    if (!d) return value
    return _formatWith(TIME_FORMATTERS, variant, d) ?? d.toLocaleTimeString()
  }
  if (type === 'datetime') {
    const d = _toDate(value, isDayFirst)
    if (!d) return value
    const [dv, tv] = String(variant || '').split('_')
    const datePart =
      _formatWith(DATE_FORMATTERS, dv || (isDayFirst ? 'dmy' : ''), d) ?? d.toLocaleDateString()
    const timePart = _formatWith(TIME_FORMATTERS, tv, d) ?? d.toLocaleTimeString()
    return `${datePart}, ${timePart}`
  }
  return value
}

function applyCustomFmt<T>(value: T, pattern: string): T | string {
  const n = displayNumber(value)
  if (isNaN(n)) return value == null ? '' : String(value)
  const { prefix, numSpec, suffix, percent } = _parseCustomPattern(pattern)
  if (!numSpec) return prefix + suffix
  const scaled = n * Math.pow(100, percent)
  const body = _renderNumSpec(scaled, numSpec)
  const sign = scaled < 0 && /[1-9]/.test(body) ? '-' : ''
  return sign + prefix + body + suffix
}
interface ParseCustomPatternResult {
  prefix: string
  numSpec: string
  suffix: string
  percent: number
}

function _parseCustomPattern(pattern: string): ParseCustomPatternResult {
  let prefix = '',
    numSpec = '',
    suffix = '',
    percent = 0
  let state = 'pre'
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern.charAt(i)
    let lit
    if (ch === '"') {
      let s = ''
      i++
      while (i < pattern.length && pattern[i] !== '"') s += pattern.charAt(i++)
      lit = s
    } else if (ch === '\\') {
      lit = pattern[i + 1] ?? ''
      i++
    } else if ('0#,.'.includes(ch) && state !== 'post') {
      state = 'num'
      numSpec += ch
      continue
    } else if (ch === '%') {
      percent++
      lit = '%'
    } else {
      lit = ch
    }
    if (state === 'num') state = 'post'
    if (state === 'pre') prefix += lit
    else suffix += lit
  }
  return { prefix, numSpec, suffix, percent }
}

function _renderNumSpec(n: number, spec: string): string {
  n = Math.abs(n)
  const dot = spec.indexOf('.')
  const intSpec = dot === -1 ? spec : spec.slice(0, dot)
  const fracSpec = dot === -1 ? '' : spec.slice(dot + 1)
  const grouping = intSpec.includes(',')
  const minInt = (intSpec.match(/0/g) || []).length
  const minFrac = (fracSpec.match(/0/g) || []).length
  const maxFrac = (fracSpec.match(/[0#]/g) || []).length

  let [ip = '', fp = ''] = n.toFixed(maxFrac).split('.')
  while (fp.length > minFrac && fp.endsWith('0')) fp = fp.slice(0, -1)
  if (fp.length < minFrac) fp = fp.padEnd(minFrac, '0')
  if (ip.length < minInt) ip = ip.padStart(minInt, '0')
  else if (ip === '0' && minInt === 0) ip = ''
  if (grouping) ip = ip.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

  return fp.length ? `${ip}.${fp}` : ip
}
