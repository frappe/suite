import { sheetOf } from '../core/delete-ranges.js'
import { colLabel, parseCellId } from '../utils/cells.js'
import type { Rect } from './types.js'

export interface CellMove {
  from: { sheet: string; rect: Rect }
  to: string
  dr: number
  dc: number
}

const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`
const REF = new RegExp(
  String.raw`"(?:[^"]|"")*"|(?<![\p{Alphabetic}\p{N}_.$'!])((?:'(?:[^']|'')+'|[\p{Alphabetic}\p{N}_][\p{Alphabetic}\p{N}_.]*)!)?` +
    String.raw`(${CELL}:${CELL}|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+|${CELL})(?![\p{Alphabetic}\p{N}_.(!])`,
  'gu',
)

const colIndex = (letters: string) => parseCellId(letters.toUpperCase() + '1')?.col ?? 0

function follows(ref: string, { from: { rect }, dr, dc }: CellMove): boolean {
  const cols = ref.match(/[A-Za-z]+/g)?.map(colIndex)
  const rows = ref.match(/\d+/g)?.map((n) => Number(n) - 1)
  const inside = (at: number[] | undefined, lo: number, hi: number, delta: number) =>
    at ? at.every((i) => i >= lo && i <= hi) : lo === 0 && hi === Infinity && delta === 0
  return inside(rows, rect.r0, rect.r1, dr) && inside(cols, rect.c0, rect.c1, dc)
}

const shift = (ref: string, dr: number, dc: number) =>
  ref
    .replace(/[A-Za-z]+/g, (letters) => colLabel(colIndex(letters) + dc))
    .replace(/\d+/g, (n) => String(Number(n) + dr))

export function moveRefs(
  formula: string,
  move: CellMove,
  { sheet, newSheet = sheet }: { sheet: string; newSheet?: string },
): string {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  return formula.replace(REF, (match: string, prefix: string | undefined, ref?: string) => {
    if (ref === undefined) return match
    const target = sheetOf(prefix, sheet)
    const moved = same(target, move.from.sheet) && follows(ref, move)
    const newTarget = moved ? move.to : target
    const kept = prefix ? same(newTarget, target) : same(newTarget, newSheet)
    const newPrefix = kept ? (prefix ?? '') : `'${newTarget.replace(/'/g, "''")}'!`
    return newPrefix + (moved ? shift(ref, move.dr, move.dc) : ref)
  })
}
