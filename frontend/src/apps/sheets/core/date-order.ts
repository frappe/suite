export type DateOrder = 'dmy' | 'mdy'

const NUMERIC_DATE = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/
const NAMED_DATE = /^(\d{1,2})([ -])([a-z]+)\2(\d{4}|\d{2})$/i
const ISO_DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/
const READ_AS_VALUE =
  /^[-=+']|^#[A-Z0/_]+[!?]?$|^\s*(?:true|false)\s*$|^[\d\s.,+\-$€₹£%e]*\d[\d\s.,+\-$€₹£%e]*$/i
const SLASHED_NAME = /^(?:(\d{1,2})\/([a-z]+)|([a-z]+)\/(\d{1,2}))\/(\d{4}|\d{2})$/i
const FORMULA_PART = /"(?:[^"]|"")*"|'(?:[^']|'')*'|([A-Za-z_][\w.]*)\s*\(|[(){},;]/g
const CRITERION = /^(<=|>=|<>|<|>|=)?(.*)$/s
const ORDERED_DATE_CODE = /^(?:d{1,2}([-/.])m{1,2}\1|m{1,2}([-/.])d{1,2}\2)y/i
const DATE_ARGS = new Set([
  'DATEVALUE',
  'DAY',
  'MONTH',
  'YEAR',
  'WEEKDAY',
  'WEEKNUM',
  'ISOWEEKNUM',
  'EDATE',
  'EOMONTH',
  'DAYS',
  'DAYS360',
  'DATEDIF',
  'NETWORKDAYS',
  'NETWORKDAYS.INTL',
  'WORKDAY',
  'WORKDAY.INTL',
  'YEARFRAC',
])
const READS_DATE = new Set([...DATE_ARGS, 'VALUE'])
const PASSES_TEXT = new Set([
  '',
  'TRIM',
  'CLEAN',
  'UPPER',
  'LOWER',
  'PROPER',
  'T',
  'IF',
  'IFS',
  'IFERROR',
  'IFNA',
  'CHOOSE',
  'SWITCH',
])
const ARITHMETIC = /^[-+*/^]$/
const ODD_ARG = (arg: number) => arg % 2 === 1
const EVEN_ARG = (arg: number) => arg > 0 && arg % 2 === 0
const SECOND_ARG = (arg: number) => arg === 1
const CRITERIA_AT = new Map([
  ['COUNTIF', SECOND_ARG],
  ['SUMIF', SECOND_ARG],
  ['AVERAGEIF', SECOND_ARG],
  ['COUNTIFS', ODD_ARG],
  ['SUMIFS', EVEN_ARG],
  ['AVERAGEIFS', EVEN_ARG],
  ['MAXIFS', EVEN_ARG],
  ['MINIFS', EVEN_ARG],
])
const NAMED_MONTH_FIRST = /^([a-z]+)\.? (\d{1,2})(,?) (\d{4}|\d{2})$/i
const MONTH_FIRST_CODE = /^(m{1,2})([-/.])(d{1,2})\2(?=y)/i
const SHOWN_DATE = /^(\d{1,2})([-/.])(\d{1,2})\2(?=(?:\d{4}|\d{2})(?:$|[ ,T]))/
export const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

const MONTH_FIRST_ZONES = new RegExp(
  '^(?:US/.+|America/(?:Adak|Anchorage|Atka|Boise|Chicago|Denver|Detroit|Fort_Wayne|Indiana/.+|' +
    'Indianapolis|Juneau|Kentucky/.+|Knox_IN|Los_Angeles|Louisville|Menominee|Metlakatla|New_York|Nome|' +
    'North_Dakota/.+|Phoenix|Puerto_Rico|Shiprock|Sitka|St_Thomas|Yakutat|' +
    'Calgary|Edmonton|Halifax|Moncton|Montreal|Regina|St_Johns|Toronto|Vancouver|Whitehorse|Winnipeg)|' +
    'Asia/(?:Chongqing|Harbin|Manila|Pyongyang|Seoul|Shanghai|Taipei|Tokyo|Ulaanbaatar|Urumqi)|' +
    'Pacific/(?:Guam|Honolulu|Johnston|Midway|Pago_Pago|Saipan|Samoa|Wake))$',
)
const PLACE =
  /^(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)\//

export function dateOrderIn(timeZone: string): DateOrder {
  return PLACE.test(timeZone) && !MONTH_FIRST_ZONES.test(timeZone) ? 'dmy' : 'mdy'
}

export function isDay(day: string, month: string, year: string): boolean {
  const y = Number(year.length === 2 ? `20${year}` : year)
  const m = Number(month)
  const d = Number(day)
  if (m < 1 || m > 12 || d < 1) return false
  return d <= new Date(Date.UTC(y || 2000, m, 0)).getUTCDate()
}

function swapMonthFirst(text: string): string | null {
  const [, month = '', sep, day = '', year = ''] = NUMERIC_DATE.exec(text) ?? []
  return sep && isDay(day, month, year) ? `${day}${sep}${month}${sep}${year}` : null
}

function swapDayFirst(text: string): string | null {
  const [, day = '', sep, month = '', year = ''] = NUMERIC_DATE.exec(text) ?? []
  return sep && isDay(day, month, year) ? `${month}${sep}${day}${sep}${year}` : null
}

function monthFirst(text: string): string | null {
  if (NUMERIC_DATE.test(text)) return swapDayFirst(text)
  const [, d = '', , name = '', y = ''] = NAMED_DATE.exec(text) ?? []
  const at = monthAt(name)
  return at >= 0 && isDay(d, String(at + 1), y) ? `${at + 1}/${d}/${y}` : null
}

function slashedName(text: string): string | null {
  const [, d1 = '', n1 = '', n2 = '', d2 = '', year = ''] = SLASHED_NAME.exec(text) ?? []
  const at = monthAt(n1 || n2)
  const day = d1 || d2
  return at >= 0 && isDay(day, String(at + 1), year) ? `${at + 1}/${day}/${year}` : null
}

type Swap = (date: string) => string | null
type Role = 'date' | 'criterion'

interface Call {
  name: string
  arg: number
  from: number
}

const nameOf = (call: Call) => call.name.replace(/^_XLFN\./, '')

function readsDate(calls: Call[]): boolean {
  for (const call of calls.toReversed()) {
    if (READS_DATE.has(nameOf(call))) return true
    if (!PASSES_TEXT.has(nameOf(call))) return false
  }
  return false
}

function dateRole(calls: Call[]): Role | null {
  const call = calls.at(-1)
  if (readsDate(calls)) return 'date'
  return call && CRITERIA_AT.get(nameOf(call))?.(call.arg) ? 'criterion' : null
}

function isOperand(formula: string, from: number, to: number): boolean {
  const before = formula.slice(0, from).trimEnd().at(-1) ?? ''
  const after = formula.slice(to).trimStart().at(0) ?? ''
  return ARITHMETIC.test(before) || ARITHMETIC.test(after)
}

function swapLiteral(literal: string, role: Role, swap: Swap): string {
  const inner = literal.slice(1, -1)
  const [, op = '', date = ''] =
    role === 'criterion' ? (CRITERION.exec(inner) ?? []) : [, '', inner]
  const swapped = swap(date)
  return swapped ? `"${op}${swapped}"` : literal
}

function inFormula(formula: string, swap: Swap): string {
  const calls: Call[] = []
  let out = ''
  let last = 0
  for (const part of formula.matchAll(FORMULA_PART)) {
    const [token, name] = part
    const end = part.index + token.length
    const call = calls.at(-1)
    if (token.startsWith('"')) {
      const whole =
        !formula.slice(call?.from, part.index).trim() && /^\s*[,;)]/.test(formula.slice(end))
      const role = isOperand(formula, part.index, end) ? 'date' : whole && dateRole(calls)
      if (!role) continue
      out += formula.slice(last, part.index) + swapLiteral(token, role, swap)
      last = end
    } else if (name) calls.push({ name: name.toUpperCase(), arg: 0, from: end })
    else if (token === '(' || token === '{') calls.push({ name: '', arg: 0, from: end })
    else if (token === ')' || token === '}') calls.pop()
    else if (call && (token === ',' || token === ';')) {
      call.arg += 1
      call.from = end
    }
  }
  return out + formula.slice(last)
}

export function typedInput(text: string, order: DateOrder): string {
  return slashedName(text) ?? (order === 'dmy' ? fromDayFirst(text) : text)
}

export function shownInput(text: string, order: DateOrder): string {
  const shown = order === 'dmy' ? toDayFirst(text) : text
  return slashedName(shown) ? `'${shown}` : shown
}

export function importedInput(text: string, order: DateOrder): string {
  return order === 'dmy' ? valueFromDayFirst(text) : text
}

export function importedText(text: string, order: DateOrder): string {
  const [, year = '', month = '', day = ''] = ISO_DATE.exec(text) ?? []
  const asDate =
    (order === 'mdy' ? swapMonthFirst(text) : monthFirst(text)) ??
    slashedName(text) ??
    (year && isDay(day, month, year) ? text : null)
  return asDate || READ_AS_VALUE.test(text) ? `'${text}` : text
}

export function isOrderedDateCode(code: string): boolean {
  return ORDERED_DATE_CODE.test(code)
}

export function monthAt(name: string): number {
  const typed = name.toLowerCase()
  return name.length < 3 ? -1 : MONTHS.findIndex((m) => isMonth(m, typed))
}

function isMonth(month: string, typed: string): boolean {
  return typed === month || typed === month.slice(0, 3) || (typed === 'sept' && month[0] === 's')
}

export interface NamedDate {
  serial: number
  code: string
}

export function dateSerial(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day) / 86400000 + 25569
}

export function namedDate(text: string): NamedDate | null {
  const t = text.trim()
  const dayFirst = NAMED_DATE.exec(t)
  const nameFirst = dayFirst ? null : NAMED_MONTH_FIRST.exec(t)
  const [day = '', sep = '', name = '', year = ''] = dayFirst
    ? [dayFirst[1], dayFirst[2], dayFirst[3], dayFirst[4]]
    : nameFirst
      ? [nameFirst[2], nameFirst[3], nameFirst[1], nameFirst[4]]
      : []
  const at = monthAt(name)
  if (at < 0 || !isDay(day, String(at + 1), year)) return null
  const typed = name.toLowerCase()
  const mon = typed.length > 3 && typed !== 'sept' ? 'mmmm' : 'mmm'
  const yr = year.length === 2 ? 'yy' : 'yyyy'
  return {
    serial: dateSerial(Number(year.length === 2 ? `20${year}` : year), at + 1, Number(day)),
    code: dayFirst ? `d${sep}${mon}${sep}${yr}` : `${mon} d${sep} ${yr}`,
  }
}

export function fromDayFirst(text: string): string {
  return text.startsWith('=') ? inFormula(text, swapDayFirst) : valueFromDayFirst(text)
}

export function toDayFirst(text: string): string {
  return text.startsWith('=') ? inFormula(text, swapMonthFirst) : valueToDayFirst(text)
}

export function valueFromDayFirst(text: string): string {
  if (text.startsWith("'")) {
    const rest = text.slice(1)
    return monthFirst(rest) && !swapMonthFirst(rest) ? rest : text
  }
  return monthFirst(text) ?? (swapMonthFirst(text) ? `'${text}` : text)
}

function valueToDayFirst(text: string): string {
  if (text.startsWith("'")) {
    const rest = text.slice(1)
    return swapMonthFirst(rest) && !monthFirst(rest) ? rest : text
  }
  return swapMonthFirst(text) ?? (monthFirst(text) ? `'${text}` : text)
}

export function swapDayMonth(text: string): string {
  return text.replace(SHOWN_DATE, '$3$2$1$2')
}

export function reorderedDate(text: string, from: DateOrder, to: DateOrder): string {
  if (from === to) return text
  return (from === 'dmy' ? swapDayFirst(text) : swapMonthFirst(text)) ?? text
}

export function copiedDayFirst(text: string): string {
  return swapMonthFirst(text) ?? text
}

export function dayFirstCode(numFmt: string): string {
  return numFmt.replace(MONTH_FIRST_CODE, '$3$2$1$2')
}

export function dayFirstShown(shown: string, numFmt: string): string {
  return MONTH_FIRST_CODE.test(numFmt) ? swapDayMonth(shown) : shown
}
