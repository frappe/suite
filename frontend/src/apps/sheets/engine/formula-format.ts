import { cellId, parseCellId } from '../utils/cells.js'
import { parseNumberFmt } from '../utils/format-number.js'

export type NumberFormatOf = (id: string, sheet: string) => unknown

interface Place {
  tab: string | null
  rows: [number, number]
  cols: [number, number]
}

type Part = Place | 'divide' | 'minus' | 'other'

const PART = new RegExp(
  [
    String.raw`\s+`,
    String.raw`((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?` +
      String.raw`(\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?` +
      String.raw`|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d{1,7}:\$?\d{1,7})(?![\w.(!])`,
    String.raw`((?:_xlfn\.)?[A-Za-z_][\w.]*)\s*\(`,
    String.raw`(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)`,
    String.raw`([-+*/(),])`,
  ].join('|'),
  'y',
)
const CARRIES_FORMAT = new Set(['SUM', 'AVERAGE'])
const DATE_TYPES = new Set(['date', 'datetime'])
const RANGE_CELLS = 1000
const LAST_ROW = 1048575
const LAST_COL = 16383

const colNumber = (letters: string) => parseCellId(`${letters.toUpperCase()}1`)?.col ?? 0

function placeOf(prefix: string, ref: string): Place {
  const tab = !prefix
    ? null
    : prefix.startsWith("'")
      ? prefix.slice(1, -2).replace(/''/g, "'")
      : prefix.slice(0, -1)
  const ends = ref.replace(/\$/g, '').split(':')
  const rows = ends.flatMap((end) => /\d+/.exec(end) ?? []).map((row) => Number(row) - 1)
  const cols = ends.flatMap((end) => /^[A-Za-z]+/.exec(end) ?? []).map(colNumber)
  const span = (at: number[], last: number): [number, number] =>
    at.length ? [Math.min(...at), Math.max(...at)] : [0, last]
  return { tab, rows: span(rows, LAST_ROW), cols: span(cols, LAST_COL) }
}

function partsOf(formula: string): Part[] | null {
  const parts: Part[] = []
  PART.lastIndex = 1
  while (PART.lastIndex < formula.length) {
    const match = PART.exec(formula)
    if (!match) return null
    const [, prefix = '', ref, name, number, sign] = match
    if (ref) parts.push(placeOf(prefix, ref))
    else if (name !== undefined) {
      if (!CARRIES_FORMAT.has(name.toUpperCase().replace(/^_XLFN\./, ''))) return null
      parts.push('other')
    } else if (sign === '/') parts.push('divide')
    else if (sign === '-') parts.push('minus')
    else if (number !== undefined || sign !== undefined) parts.push('other')
  }
  return parts
}

export function inheritedNumberFormat(
  formula: string,
  sheet: string,
  numberFormatOf: NumberFormatOf,
  sheetNamed: (name: string) => string | null = (name) => name,
): string | null {
  if (!formula.startsWith('=')) return null
  const parts = partsOf(formula)
  if (!parts) return null
  const formatAt = (part: Part | undefined) => {
    if (!part || typeof part === 'string') return null
    const name = part.tab === null ? sheet : sheetNamed(part.tab)
    if (name === null) return null
    const [top, bottom] = part.rows
    const [left, right] = part.cols
    let seen = 0
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++) {
        const format = numberFormatOf(cellId(row, col), name)
        if (typeof format === 'string' && format) return format
        if (++seen >= RANGE_CELLS) return null
      }
    return null
  }
  const isDate = (part: Part | undefined) => DATE_TYPES.has(parseNumberFmt(formatAt(part)).type)
  const [first, sign, second] = parts
  if (parts.length === 3 && sign === 'minus' && isDate(first) && isDate(second)) return null
  for (let i = 0; i < parts.length; i++) {
    const format = parts[i - 1] === 'divide' ? null : formatAt(parts[i])
    if (format) return format
  }
  return null
}

export interface InheritDeps {
  numberFormatOf: NumberFormatOf
  setNumberFormat: (id: string, sheet: string, numberFormat: string) => void
  sheetNamed?: (name: string) => string | null
}

export function inheritFormats(
  writes: Record<string, string>,
  sheet: string,
  { numberFormatOf, setNumberFormat, sheetNamed }: InheritDeps,
): void {
  for (const [id, input] of Object.entries(writes)) {
    if (numberFormatOf(id, sheet)) continue
    const numberFormat = inheritedNumberFormat(input, sheet, numberFormatOf, sheetNamed)
    if (numberFormat) setNumberFormat(id, sheet, numberFormat)
  }
}
