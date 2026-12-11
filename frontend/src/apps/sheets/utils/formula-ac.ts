export const AC_FUNS = new Map<string, string>(
  Object.entries({
    ABS: '(number)',
    AND: '(logical1, ...)',
    AVERAGE: '(number1, ...)',
    AVERAGEIF: '(range, criteria, [avg_range])',
    CEILING: '(number, significance)',
    CHOOSE: '(index, value1, ...)',
    COLUMN: '([reference])',
    COLUMNS: '(array)',
    CONCAT: '(text1, ...)',
    CONCATENATE: '(text1, ...)',
    COUNT: '(value1, ...)',
    COUNTA: '(value1, ...)',
    COUNTBLANK: '(range)',
    COUNTIF: '(range, criteria)',
    COUNTIFS: '(range1, criteria1, ...)',
    DATE: '(year, month, day)',
    DAY: '(date)',
    EXP: '(number)',
    FALSE: '()',
    FIND: '(find_text, within_text, [start])',
    FLOOR: '(number, significance)',
    HLOOKUP: '(value, table, row, [range])',
    HOUR: '(time)',
    IF: '(test, value_if_true, [value_if_false])',
    IFERROR: '(value, value_if_error)',
    IFS: '(condition1, value1, ...)',
    INDEX: '(array, row, [col])',
    INDIRECT: '(ref_text)',
    INT: '(number)',
    ISBLANK: '(value)',
    ISERROR: '(value)',
    ISNUMBER: '(value)',
    ISTEXT: '(value)',
    LARGE: '(array, k)',
    LEFT: '(text, [num_chars])',
    LEN: '(text)',
    LN: '(number)',
    LOG: '(number, [base])',
    LOWER: '(text)',
    MATCH: '(value, array, [type])',
    MAX: '(number1, ...)',
    MID: '(text, start, num_chars)',
    MIN: '(number1, ...)',
    MINUTE: '(time)',
    MOD: '(number, divisor)',
    MONTH: '(date)',
    NOT: '(logical)',
    NOW: '()',
    OR: '(logical1, ...)',
    PI: '()',
    POWER: '(base, exponent)',
    PRODUCT: '(number1, ...)',
    PROPER: '(text)',
    RAND: '()',
    RANDBETWEEN: '(bottom, top)',
    RANK: '(number, ref, [order])',
    REPLACE: '(text, start, num_chars, new_text)',
    REPT: '(text, times)',
    RIGHT: '(text, [num_chars])',
    ROUND: '(number, digits)',
    ROUNDDOWN: '(number, digits)',
    ROUNDUP: '(number, digits)',
    ROW: '([reference])',
    ROWS: '(array)',
    SEARCH: '(find_text, within_text, [start])',
    SMALL: '(array, k)',
    SQRT: '(number)',
    SUBSTITUTE: '(text, old, new, [instance])',
    SUM: '(number1, ...)',
    SUMIF: '(range, criteria, [sum_range])',
    SUMIFS: '(sum_range, range1, criteria1, ...)',
    SUMPRODUCT: '(array1, ...)',
    TEXT: '(value, format_text)',
    TEXTJOIN: '(delimiter, ignore_empty, text1, ...)',
    TIME: '(hour, minute, second)',
    TODAY: '()',
    TRIM: '(text)',
    TRUE: '()',
    UPPER: '(text)',
    VALUE: '(text)',
    VLOOKUP: '(value, table, col_index, [range_lookup])',
    XLOOKUP: '(lookup, lookup_array, return_array, [if_not_found], [match_mode])',
    WEEKDAY: '(date, [return_type])',
    YEAR: '(date)',
    SPARKLINE: '(data_range, [type], [color])',
  }),
)

export interface SignatureContext {
  fn: string
  argIndex: number
}

export const AC_FUN_KEYS: readonly string[] = [...AC_FUNS.keys()].sort()

const COMMON_FUNS = [
  'SUM',
  'AVERAGE',
  'COUNT',
  'IF',
  'MAX',
  'MIN',
  'VLOOKUP',
  'SUMIF',
  'COUNTIF',
  'IFERROR',
  'ROUND',
  'COUNTA',
  'SUMIFS',
  'COUNTIFS',
  'AVERAGEIF',
  'XLOOKUP',
  'INDEX',
  'MATCH',
  'SUMPRODUCT',
  'TODAY',
  'AND',
  'OR',
  'CONCATENATE',
  'LEFT',
  'RIGHT',
  'LEN',
  'TEXT',
  'DATE',
  'NOW',
  'TRIM',
]

const COMMON_RANK = new Map(COMMON_FUNS.map((name, i) => [name, i]))

export function matchFunctions(prefix: string, limit: number): string[] {
  const up = prefix.toUpperCase()
  const rank = (name: string) => (name === up ? -1 : (COMMON_RANK.get(name) ?? COMMON_FUNS.length))
  return AC_FUN_KEYS.filter((n) => n.startsWith(up))
    .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, limit)
}

export function parseAcToken(
  value: string,
  cursor: number,
): { tok: string; tokStart: number } | null {
  if (!value || !value.startsWith('=')) return null
  const before = value.slice(0, cursor)
  const m = before.match(/(?:[=(+\-*/&^,])([A-Za-z][A-Za-z0-9_]*)$|^=([A-Za-z][A-Za-z0-9_]*)$/)
  if (!m) return null
  const tok = m[1] || m[2] || ''
  return { tok, tokStart: cursor - tok.length }
}

export function parseSignatureContext(value: string, cursor: number): SignatureContext | null {
  if (!value || !value.startsWith('=')) return null
  const s = value.slice(0, cursor)
  const stack: (SignatureContext | null)[] = []
  let inStr = false
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i)
    if (inStr) {
      if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '(') {
      const name = s.slice(0, i).match(/([A-Za-z][A-Za-z0-9_]*)$/)
      stack.push(name ? { fn: (name[1] ?? '').toUpperCase(), argIndex: 0 } : null)
    } else if (ch === ')') stack.pop()
    else if (ch === ',') {
      const top = stack[stack.length - 1]
      if (top) top.argIndex++
    }
  }
  for (let i = stack.length - 1; i >= 0; i--) {
    const ctx = stack[i]
    if (ctx && AC_FUNS.get(ctx.fn)) return ctx
  }
  return null
}

const RANGE_SUGGEST_FUNS = new Set([
  'SUM',
  'AVERAGE',
  'COUNT',
  'COUNTA',
  'MAX',
  'MIN',
  'PRODUCT',
  'MEDIAN',
])

export function shouldSuggestRange(value: string, cursor: number): boolean {
  const ctx = parseSignatureContext(value, cursor)
  if (!ctx || ctx.argIndex !== 0 || !RANGE_SUGGEST_FUNS.has(ctx.fn)) return false
  const left = value.slice(0, cursor).replace(/\s+$/, '')
  if (!left.endsWith('(')) return false
  const right = value.slice(cursor).replace(/^\s+/, '')
  return right === '' || right.startsWith(')') || right.startsWith(',')
}

export function isNumericText(v: unknown): boolean {
  if (v == null) return false
  const stripped = String(v).replace(/[$€£₹%,\s]/g, '')
  return stripped !== '' && Number.isFinite(Number(stripped))
}

export function detectAdjacentRange(
  r: number,
  c: number,
  isNumericAt: (r: number, c: number) => boolean,
): { r0: number; c0: number; r1: number; c1: number } | null {
  if (r - 1 >= 0 && isNumericAt(r - 1, c)) {
    let top = r - 1
    while (top - 1 >= 0 && isNumericAt(top - 1, c)) top--
    if (r - top >= 2) return { r0: top, c0: c, r1: r - 1, c1: c }
  }
  if (c - 1 >= 0 && isNumericAt(r, c - 1)) {
    let left = c - 1
    while (left - 1 >= 0 && isNumericAt(r, left - 1)) left--
    if (c - left >= 2) return { r0: r, c0: left, r1: r, c1: c - 1 }
  }
  return null
}

export function describeSignature(
  fn: string,
  argIndex: number,
): { params: string[]; active: number } | null {
  const sig = AC_FUNS.get(fn)
  if (!sig) return null
  const inner = sig.slice(1, -1).trim()
  if (!inner) return { params: [], active: -1 }
  const params = inner.split(',').map((p) => p.trim())
  const repeat = params[params.length - 1] === '...' ? params.length - 2 : -1
  let active
  if (repeat >= 0 && argIndex >= repeat) active = repeat
  else if (argIndex < params.length) active = argIndex
  else active = -1
  return { params, active }
}
