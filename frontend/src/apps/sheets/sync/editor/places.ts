import type { Rect } from '../../engine/types'
import { boxIn, type Lists, type Tab } from '../lists'
import type { CellRange } from '../steps'

export const pointOf = (row: number, col: number): Rect => ({ r0: row, c0: col, r1: row, c1: col })

export function idsOf(tab: Tab, { r0, c0, r1, c1 }: Rect): CellRange | null {
  const row = (at: number) => tab.rows.at(Math.min(at, tab.rows.length - 1))
  const col = (at: number) => tab.cols.at(Math.min(at, tab.cols.length - 1))
  const [a, b, c, d] = [row(r0), col(c0), row(r1), col(c1)]
  return a && b && c && d ? [a, b, c, d] : null
}

export function rectOf(tab: Tab, range: CellRange): Rect | null {
  const box = boxIn(tab, range)
  return box && { r0: box[0], c0: box[1], r1: box[2], c1: box[3] }
}

export interface Source {
  sheet: string
  range: string
}

const SOURCE = /^=?(?:(?:'((?:[^']|'')+)'|([^'!]+))!)?([$A-Z\d:]+)$/i

export function readSource(formula: unknown, home: string): Source | null {
  const [, quoted, name, range] = typeof formula === 'string' ? (SOURCE.exec(formula) ?? []) : []
  if (!range) return null
  const sheet = quoted?.replace(/''/g, "'") ?? name ?? home
  return { sheet, range: range.replace(/\$/g, '').toUpperCase() }
}

export function sourceFormula({ sheet, range }: Source): string {
  return `='${sheet.replace(/'/g, "''")}'!${range}`
}

export function tabNamed(lists: Lists, name: unknown): Tab | undefined {
  return typeof name === 'string' ? lists.named(name) : undefined
}
