import type * as Y from 'yjs'

import { copiedDayFirst } from '../core/date-order'
import { colLabel } from '../utils/cells'
import { axis, isDocDayFirst, parseCellKey, roots } from './schema'
import { docSheets } from './stores'

const ESCAPES = new Map<string, string>([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
])

function escape(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ESCAPES.get(c)!)
}

const MAX_COLSPAN = 1000

function emptyCells(count: number): string {
  let html = ''
  for (let left = count; left > 0; left -= MAX_COLSPAN) {
    const span = Math.min(left, MAX_COLSPAN)
    html += span > 1 ? `<td colspan="${span}"></td>` : '<td></td>'
  }

  return html
}

function rowCells(cells: Map<number, string>, cols: number[]): string {
  let html = ''
  let gap = 0
  for (const c of cols) {
    const input = cells.get(c)
    if (input === undefined) {
      gap++
      continue
    }

    html += `${emptyCells(gap)}<td>${escape(input)}</td>`
    gap = 0
  }

  return html
}

export function docToHtml(doc: Y.Doc): string {
  const sheets = docSheets(doc)
  const isDayFirst = isDocDayFirst(doc)
  const grids = new Map(sheets.map((s) => [s.id, new Map<number, Map<number, string>>()]))
  const place = new Map(
    sheets.map((s) => [s.id, { rows: axis(doc, s.id, 'rows'), cols: axis(doc, s.id, 'cols') }]),
  )
  roots(doc).inputs.forEach((input, key) => {
    const cell = parseCellKey(key)
    const at = cell && place.get(cell.sheetId)
    if (!cell || !at) return
    const row = at.rows.posOf(cell.rowId)
    const col = at.cols.posOf(cell.colId)
    if (row < 0 || col < 0) return
    const grid = grids.get(cell.sheetId)!
    let cols = grid.get(row)
    if (!cols) grid.set(row, (cols = new Map()))
    cols.set(col, isDayFirst ? copiedDayFirst(String(input)) : String(input))
  })

  return tablesToHtml(sheets.map((s) => ({ name: s.name, grid: grids.get(s.id)! })))
}

export type TypedGrid = Map<number, Map<number, string>>

export function tablesToHtml(sheets: { name: string; grid: TypedGrid }[]): string {
  return sheets
    .map(({ name, grid }) => {
      const rows = [...grid.keys()].sort((a, b) => a - b)
      const cols = [...new Set(rows.flatMap((r) => [...grid.get(r)!.keys()]))].sort((a, b) => a - b)
      const body = rows.length
        ? [
            `<tr><th></th>${cols.map((c) => `<th>${colLabel(c)}</th>`).join('')}</tr>`,
            ...rows.map((r) => `<tr><th>${r + 1}</th>${rowCells(grid.get(r)!, cols)}</tr>`),
          ].join('')
        : ''
      return `<table><caption>${escape(name)}</caption><tbody>${body}</tbody></table>`
    })
    .join('')
}
