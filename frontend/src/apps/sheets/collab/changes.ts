import type * as Y from 'yjs'

import { cellId } from '../utils/cells'
import { axis, parseCellKey, roots } from './schema'
import { docSheets } from './stores'

export interface ChangedCell {
  sheet: string
  cell: string
}

export type ChangedCellMap = Record<string, Record<string, boolean>>

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function changedCells(version: Y.Doc, current: Y.Doc): ChangedCell[] {
  const then = roots(version)
  const now = roots(current)
  const sheets = docSheets(version)
  const order = new Map(sheets.map((sheet, index) => [sheet.id, index]))
  const keys = new Set([
    ...then.inputs.keys(),
    ...now.inputs.keys(),
    ...then.formats.keys(),
    ...now.formats.keys(),
  ])
  const found: { tab: number; row: number; col: number; cell: ChangedCell }[] = []
  for (const key of keys) {
    const isSame =
      (then.inputs.get(key) ?? '') === (now.inputs.get(key) ?? '') &&
      same(then.formats.get(key) ?? null, now.formats.get(key) ?? null)
    const parsed = isSame ? null : parseCellKey(key)
    const tab = parsed ? order.get(parsed.sheetId) : undefined
    if (!parsed || tab === undefined) continue
    const row = axis(version, parsed.sheetId, 'rows').posOf(parsed.rowId)
    const col = axis(version, parsed.sheetId, 'cols').posOf(parsed.colId)
    if (row < 0 || col < 0) continue
    found.push({ tab, row, col, cell: { sheet: sheets[tab]!.name, cell: cellId(row, col) } })
  }
  found.sort((a, b) => a.tab - b.tab || a.row - b.row || a.col - b.col)
  return found.map(({ cell }) => cell)
}

export function changedCellMap(cells: readonly ChangedCell[]) {
  const map: ChangedCellMap = {}
  for (const { sheet, cell } of cells) (map[sheet] ??= {})[cell] = true
  return map
}
