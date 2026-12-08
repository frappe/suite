import { CURRENCIES, displayNumber, parseNumberFmt } from '../utils/format-number.js'

export interface XlsxCell {
  t: 'n' | 's' | 'b' | 'd'
  v: number | string | boolean | Date
  f?: string
  z?: string
}

export interface XlsxCellIn {
  t?: string
  v?: unknown
  f?: string | null | undefined
  z?: string | undefined
}

const DATE_Z: Record<string, string> & { ymd: string } = {
  dmy: 'dd/mm/yyyy',
  mdy: 'mm/dd/yyyy',
  ymd: 'yyyy-mm-dd',
  long: 'd mmm yyyy',
  full: 'ddd, d mmm yyyy',
}
const ORDERED_Z = new Map<string, readonly [monthFirst: string, dayFirst: string]>([
  ['short', ['m/d/yyyy', 'd/m/yyyy']],
  ['padded', ['mm/dd/yyyy', 'dd/mm/yyyy']],
])
const TIME_Z: Record<string, string> & { hm: string } = {
  hm: 'hh:mm',
  hms: 'hh:mm:ss',
  hm12: 'h:mm AM/PM',
  hms12: 'h:mm:ss AM/PM',
}
const Z_DATE = _invert(DATE_Z)
const Z_TIME = _invert(TIME_Z)
const SYMBOL_TO_CODE: Record<string, string> = {}
for (const [code, c] of [...CURRENCIES])
  if (!(c.symbol in SYMBOL_TO_CODE)) SYMBOL_TO_CODE[c.symbol] = code

function _dec(n: number) {
  return n > 0 ? '.' + '0'.repeat(n) : ''
}
function _decCount(z: string) {
  const m = z.match(/\.(0+)/)
  return m ? (m[1] ?? '').length : 0
}
function _hasActivePercent(z: string) {
  let inQuote = false
  for (let i = 0; i < z.length; i++) {
    const c = z[i]
    if (c === '\\') {
      i++
      continue
    }
    if (c === '"') {
      inQuote = !inQuote
      continue
    }
    if (c === '%' && !inQuote) return true
  }
  return false
}
function _invert(o: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]))
}

export function numFmtToZ(
  fmt: unknown,
  { dayFirst = false }: { dayFirst?: boolean } = {},
): string | null {
  if (!fmt) return null
  const s = String(fmt)
  if (s.startsWith('custom:')) return s.slice(7) || null
  const { type, variant, decimals } = parseNumberFmt(s)
  if (type === 'text') return '@'
  if (type === 'number') return '#,##0' + _dec(decimals ?? 0)
  if (type === 'percentage') return '0' + _dec(decimals ?? 2) + '%'
  if (type === 'currency') {
    const cfg = CURRENCIES.get(variant) ?? CURRENCIES.get('USD')
    if (!cfg) return null
    return `"${cfg.symbol}"#,##0` + _dec(decimals ?? cfg.defaultDecimals)
  }
  if (type === 'date')
    return ORDERED_Z.get(variant)?.[dayFirst ? 1 : 0] || DATE_Z[variant] || DATE_Z.ymd
  if (type === 'time') return TIME_Z[variant] || TIME_Z.hm
  if (type === 'datetime') {
    const [dv = '', tv = ''] = String(variant || '').split('_')
    return `${DATE_Z[dv] || DATE_Z.ymd} ${TIME_Z[tv] || TIME_Z.hm}`
  }
  return null
}

export function zToNumFmt(z: string | null | undefined): string {
  if (!z || z === 'General') return ''
  const t = z.trim()
  if (t === '@') return 'text'
  if (Z_DATE[t]) return 'date:' + Z_DATE[t]
  if (Z_TIME[t]) return 'time:' + Z_TIME[t]
  const sp = t.indexOf(' ')
  if (sp > 0 && Z_DATE[t.slice(0, sp)] && Z_TIME[t.slice(sp + 1)]) {
    return `datetime:${Z_DATE[t.slice(0, sp)]}_${Z_TIME[t.slice(sp + 1)]}`
  }
  if (_hasActivePercent(t)) return _withDec('percentage', _decCount(t))
  const sym = t.match(/^"([^"]+)"#,##0/)?.[1]
  if (sym && SYMBOL_TO_CODE[sym]) return `currency:${SYMBOL_TO_CODE[sym]}:${_decCount(t)}`
  if (/^#,##0(\.0+)?$/.test(t)) return _withDec('number', _decCount(t))
  return 'custom:' + z
}

export function numFmtFromEngine(
  code: string | null | undefined,
  { dates = false }: { dates?: boolean } = {},
): string {
  if (!code || /^general$/i.test(code) || code === '@') return ''
  const fmt = zToNumFmt(/^\$#,##0(\.0+)?$/.test(code) ? `"$"${code.slice(1)}` : code)
  if (DATE_TYPES.has(parseNumberFmt(fmt).type)) return dates ? fmt : ''
  if (dates && /[dy]/i.test(code.replace(/"[^"]*"/g, ''))) {
    if (/h/i.test(code)) return 'datetime'
    return /^\s*y/i.test(code) ? 'date:ymd' : /^\s*d/i.test(code) ? 'date:dmy' : 'date:mdy'
  }
  if (fmt.startsWith('custom:') && !/[0#]/.test(code.replace(/"[^"]*"/g, ''))) return ''
  return fmt
}

function _withDec(type: 'number' | 'percentage', dec: number) {
  if (type === 'percentage') return dec === 2 ? 'percentage' : `percentage:${dec}`
  return dec === 0 ? 'number' : `number:${dec}`
}

const DATE_TYPES = new Set(['date', 'time', 'datetime'])

function _isNumeric(v: unknown) {
  if (typeof v === 'number') return isFinite(v)
  if (typeof v !== 'string' || v.trim() === '') return false
  return isFinite(Number(v)) && !/^[+0]\d/.test(v.trim())
}

function _serial(y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number {
  return Date.UTC(y, mo, d) / 86400000 + 25569 + (h * 3600 + mi * 60 + s) / 86400
}

function _toSerial(v: unknown): number | null {
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return null
    return _serial(
      v.getUTCFullYear(),
      v.getUTCMonth(),
      v.getUTCDate(),
      v.getUTCHours(),
      v.getUTCMinutes(),
      v.getUTCSeconds(),
    )
  }
  const s = String(v).trim()
  if (!s) return null
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) {
    const [y, mo, d, h, mi, sec] = m.slice(1).map((x) => Number(x || 0))
    return _serial(y!, mo! - 1, d!, h, mi, sec)
  }
  const d = new Date(s)
  if (isNaN(d.getTime())) return null
  return _serial(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
  )
}

function _iso(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  const base = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`
  if (d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds()) {
    return `${base} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`
  }
  return base
}

export function toXlsxCell(
  raw: unknown,
  computed: unknown,
  fmt: unknown,
  { dayFirst = false }: { dayFirst?: boolean } = {},
): XlsxCell | null {
  const isFormula = typeof raw === 'string' && raw.startsWith('=')
  let src = isFormula ? computed : raw
  if (!isFormula && (src === '' || src == null)) return null
  const quoted = !isFormula && typeof src === 'string' && src.startsWith("'")
  if (isFormula && !_isNumeric(src) && !isNaN(displayNumber(src))) src = displayNumber(src)

  const z = numFmtToZ(fmt, { dayFirst })
  const cell: Partial<XlsxCell> = {}
  if (isFormula) cell.f = raw.slice(1)

  const { type } = parseNumberFmt(fmt || '')
  const asDate = DATE_TYPES.has(type) && !_isNumeric(src) && !quoted ? _toSerial(src) : null
  if (quoted) {
    cell.t = 's'
    cell.v = String(src).slice(1)
  } else if (asDate != null) {
    cell.t = 'n'
    cell.v = asDate
  } else if (src === true || src === false || src === 'TRUE' || src === 'FALSE') {
    cell.t = 'b'
    cell.v = src === true || src === 'TRUE'
  } else if (_isNumeric(src) && type !== 'text') {
    cell.t = 'n'
    cell.v = Number(src)
  } else {
    cell.t = 's'
    cell.v = src == null ? '' : String(src)
  }
  const numericFmt = type === 'number' || type === 'currency' || type === 'percentage'
  if (z && !(cell.t === 's' && numericFmt)) cell.z = z
  // SAFETY: each branch above assigns both t and v before this synchronous return; staging the optional f first preserves SheetJS's f/t/v/z property order.
  return cell as XlsxCell
}
interface FromXlsxCellResult {
  value: string
  fmt: string
}

export function fromXlsxCell(cell: XlsxCellIn | null | undefined): FromXlsxCellResult {
  if (!cell) return { value: '', fmt: '' }
  let fmt = cell.z ? zToNumFmt(cell.z) : ''
  if (fmt.startsWith('custom:')) fmt = numFmtFromEngine(cell.z, { dates: true }) || fmt
  const isDate = parseNumberFmt(fmt).type === 'date'
  let value: string
  if (cell.f != null && cell.f !== '') value = '=' + cell.f
  else if (cell.t === 'd' && cell.v instanceof Date) value = _iso(cell.v)
  else if (isDate && typeof cell.v === 'number' && Number.isInteger(cell.v))
    value = _iso(new Date((cell.v - 25569) * 86400000))
  else if (cell.t === 'b') value = cell.v ? 'TRUE' : 'FALSE'
  else if (cell.v == null) value = ''
  else value = String(cell.v)
  return { value, fmt }
}
