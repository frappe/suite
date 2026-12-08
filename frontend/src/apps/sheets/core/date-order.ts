export type DateOrder = 'dmy' | 'mdy'

const NUMERIC_DATE = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/
const NAMED_DATE = /^(\d{1,2})([ /-])([a-z]+)\2(\d{4}|\d{2})$/i
const NAMED_SLASHED = /^([a-z]+)\/(\d{1,2})\/(\d{4}|\d{2})$/i
const FORMULA_TEXT = /"((?:[^"]|"")*)"/g
const CRITERION = /^(<=|>=|<>|<|>|=)?(.*)$/s
const NAMED_MONTH_FIRST = /^([a-z]+)\.? (\d{1,2})(,?) (\d{4}|\d{2})$/i
const MONTH_FIRST_CODE = /^(m{1,2})([-/.])(d{1,2})\2(?=y)/i
const SHOWN_DATE = /^(\d{1,2})([-/.])(\d{1,2})\2(?=(?:\d{4}|\d{2})(?:$|[ ,T]))/
const MONTHS = [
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

function isDay(day: string, month: string, year: string): boolean {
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

function monthFirst(text: string): string | null {
  const [, day = '', sep, month = '', year = ''] = NUMERIC_DATE.exec(text) ?? []
  if (sep) return isDay(day, month, year) ? `${month}${sep}${day}${sep}${year}` : null
  const [, d = '', , name = '', y = ''] = NAMED_DATE.exec(text) ?? []
  const at = monthAt(name)
  return at >= 0 && isDay(d, String(at + 1), y) ? `${at + 1}/${d}/${y}` : slashedName(text)
}

function slashedName(text: string): string | null {
  const [, name = '', day = '', year = ''] = NAMED_SLASHED.exec(text) ?? []
  const at = monthAt(name)
  return at >= 0 && isDay(day, String(at + 1), year) ? `${at + 1}/${day}/${year}` : null
}

export function withNamedMonth(text: string): string {
  const slashed = NAMED_DATE.exec(text)?.[2] === '/' ? monthFirst(text) : slashedName(text)
  return slashed ?? text
}

function inFormula(formula: string, swap: (date: string) => string | null): string {
  if (/^=\s*"(?:[^"]|"")*"\s*$/.test(formula)) return formula
  return formula.replace(FORMULA_TEXT, (literal, inner: string, at: number) => {
    const joined =
      /&\s*$/.test(formula.slice(0, at)) || /^\s*&/.test(formula.slice(at + literal.length))
    const [, op = '', date = ''] = CRITERION.exec(inner) ?? []
    const swapped = joined ? null : swap(date)
    return swapped ? `"${op}${swapped}"` : literal
  })
}

function dayFirstDate(date: string): string | null {
  return NUMERIC_DATE.test(date) ? monthFirst(date) : null
}

function monthAt(name: string): number {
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
  return text.startsWith('=') ? inFormula(text, dayFirstDate) : valueFromDayFirst(text)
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

export function copiedDayFirst(text: string): string {
  return swapMonthFirst(text) ?? text
}

export function dayFirstCode(numFmt: string): string {
  return numFmt.replace(MONTH_FIRST_CODE, '$3$2$1$2')
}

export function dayFirstShown(shown: string, numFmt: string): string {
  return MONTH_FIRST_CODE.test(numFmt) ? swapDayMonth(shown) : shown
}
