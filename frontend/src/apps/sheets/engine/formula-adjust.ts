import { colLabel } from '../utils/cells.js'

function _colIndex(letters: string): number {
  return letters.split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1
}

function _shiftRef(
  cDollar: string,
  colStr: string,
  rDollar: string,
  rowStr: string,
  dr: number,
  dc: number,
): string {
  const col = _colIndex(colStr)
  const row = parseInt(rowStr, 10) - 1
  const newCol = cDollar ? col : col + dc
  const newRow = rDollar ? row : row + dr
  if (newCol < 0 || newRow < 0) return `${cDollar}${colStr}${rDollar}${rowStr}`
  return `${cDollar}${colLabel(newCol)}${rDollar}${newRow + 1}`
}

const SHEET_PREFIX = String.raw`(?:'(?:[^']|'')*'|[\p{Alphabetic}_][\p{Alphabetic}\p{N}_.]*)!`
const CELL = String.raw`(\$?)([A-Za-z]+)(\$?)(\d+)`
const REF_UNIT = new RegExp(
  String.raw`("(?:[^"]|"")*")|(?<![\p{Alphabetic}\p{N}_$'!])(${SHEET_PREFIX})?${CELL}` +
    String.raw`(?:(\s*:\s*)(${SHEET_PREFIX})?${CELL})?(?![\p{Alphabetic}\p{N}_(!])|'(?:[^']|'')*'`,
  'gu',
)

function _leavesSheet(
  cDollar: string,
  colStr: string,
  rDollar: string,
  rowStr: string,
  dr: number,
  dc: number,
) {
  return (
    (!cDollar && _colIndex(colStr.toUpperCase()) + dc < 0) ||
    (!rDollar && parseInt(rowStr, 10) - 1 + dr < 0)
  )
}

function _refErrorsOffSheet(formula: string, dr: number, dc: number): string {
  return formula.replace(REF_UNIT, (match: string, _str: string | undefined, ...g: string[]) => {
    const [, c1 = '', col1, r1 = '', row1 = '', , , c2, col2, r2, row2] = g
    if (col1 === undefined) return match
    const off =
      _leavesSheet(c1, col1, r1, row1, dr, dc) ||
      (col2 !== undefined && _leavesSheet(c2 ?? '', col2, r2 ?? '', row2 ?? '', dr, dc))
    return off ? '#REF!' : match
  })
}

export function adjustFormula<T>(
  formula: T,
  dr: number,
  dc: number,
  { keepOffSheet = false }: { keepOffSheet?: boolean } = {},
): T | string {
  if (!formula || typeof formula !== 'string' || !formula.startsWith('=')) return formula
  if (dr === 0 && dc === 0) return formula
  const src = keepOffSheet ? formula : _refErrorsOffSheet(formula, dr, dc)
  return src.replace(REF_UNIT, (match: string, _str: string | undefined, ...g: string[]) => {
    const [p1 = '', c1 = '', col1, r1 = '', row1 = '', sep = '', p2 = ''] = g
    if (col1 === undefined) return match
    const [c2 = '', col2, r2 = '', row2 = ''] = g.slice(7)
    const start = p1 + _shiftRef(c1, col1.toUpperCase(), r1, row1, dr, dc)
    if (col2 === undefined) return start
    return start + sep + p2 + _shiftRef(c2, col2.toUpperCase(), r2, row2, dr, dc)
  })
}

export function renameSheetInFormula<T>(
  formula: T,
  oldName: string | null | undefined,
  newName: string | null | undefined,
): T | string {
  if (!formula || typeof formula !== 'string' || !formula.startsWith('=')) return formula
  if (!oldName || !newName || oldName === newName) return formula

  const esc = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const needsQuotes = /[\s'!]/.test(newName)
  const replacement = needsQuotes ? `'${newName.replace(/'/g, "''")}'!` : `${newName}!`

  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(new RegExp(`'${esc}'!`, 'g'), replacement)
            .replace(new RegExp(`(?<![A-Za-z0-9_'])${esc}!`, 'g'), replacement),
    )
    .join('')
}

export function renameSheetsInFormula<T>(formula: T, renames: Record<string, string>): T | string {
  if (typeof formula !== 'string' || !formula.startsWith('=')) return formula
  const to = new Map(
    Object.entries(renames)
      .filter(([from, name]) => from !== name)
      .map(([from, name]) => [from.toLowerCase(), name]),
  )
  if (!to.size) return formula
  const bare = [...to.keys()].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const ref = new RegExp(`'((?:[^']|'')+)'!|(?<![A-Za-z0-9_.'])(${bare})!`, 'gi')
  const rename = (match: string, quoted?: string, plain?: string) => {
    const name = to.get((quoted?.replace(/''/g, "'") ?? plain ?? '').toLowerCase())
    if (name == null) return match
    return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? `${name}!` : `'${name.replace(/'/g, "''")}'!`
  }
  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) => (i % 2 ? part : part.replace(ref, rename)))
    .join('')
}
