import { colLabel, parseCellId } from '../utils/cells.js'
import { getTextWrap, isWrapText, lineHeightFor, wrapLines } from '../utils/text-wrap.js'
import { chipFont } from './chip-geometry.js'
import { DEFAULT_FONT_SIZE } from './constants.js'
import type { CellFormat, CellValue } from './types.js'

export type MeasureContext = Pick<
  CanvasRenderingContext2D,
  'save' | 'restore' | 'measureText' | 'font'
>

export interface AutofitOptions {
  ctx: MeasureContext
  colWidth(c: number): number
  cellIds(): Iterable<string>
  valueAt(id: string): CellValue
  formatAt(id: string): CellFormat
}

export type PendingWrites = Readonly<{ [id: string]: CellValue }>

export interface Autofit {
  fitColWidths(
    match: (col: number) => boolean,
    valueAt?: AutofitOptions['valueAt'],
  ): Map<number, number>
  measureRows(
    match: (row: number) => boolean,
    writes?: PendingWrites,
    valueAt?: AutofitOptions['valueAt'],
  ): Map<number, { height: number; tall: boolean }>
  wrappedRows(cols: ReadonlySet<number>): number[]
}

type RowCell = { id: string; row: number; col: number; value: CellValue }

const CELL_PAD = 12
const HEADER_PAD = 16
const MIN_COL_W = 40
const MAX_COL_W = 600
const ROW_PAD = 6
const MAX_ROW_H = 400
const BASE_FONT = `${DEFAULT_FONT_SIZE}px InterVar, Inter, ui-sans-serif, system-ui, sans-serif`

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

export function createAutofit(o: AutofitOptions, minRowH: number | (() => number)): Autofit {
  const { ctx } = o
  const rowFloor = typeof minRowH === 'function' ? minRowH : () => minRowH

  function measureWidth(text: CellValue, fmt: CellFormat): number {
    ctx.save()
    ctx.font = `${fmt.italic ? 'italic' : 'normal'} ${fmt.bold ? 'bold' : 'normal'} ${BASE_FONT}`
    const w = ctx.measureText(String(text)).width
    ctx.restore()
    return w
  }

  function visualLines(value: CellValue, c: number, fmt: CellFormat): number {
    if (getTextWrap(fmt) !== 'wrap') return String(value).split('\n').length
    ctx.save()
    ctx.font = chipFont(fmt)
    const maxW = Math.max(1, o.colWidth(c) - 8)
    const n = wrapLines(value, maxW, (t) => ctx.measureText(t).width).length
    ctx.restore()
    return n
  }

  function* cellsWhere(
    match: (row: number, col: number) => boolean,
    valueAt = o.valueAt,
  ): Generator<RowCell> {
    for (const id of o.cellIds()) {
      const p = parseCellId(id)
      if (!p || !match(p.row, p.col)) continue
      const value = valueAt(id)
      if (value == null || value === '') continue
      yield { id, row: p.row, col: p.col, value }
    }
  }

  function fitColWidths(match: (col: number) => boolean, valueAt = o.valueAt): Map<number, number> {
    const widths = new Map<number, number>()
    for (const { id, col, value } of cellsWhere((_, c) => match(c), valueAt)) {
      const fmt = o.formatAt(id)
      if (isWrapText(fmt)) continue
      const widest = widths.get(col) ?? measureWidth(colLabel(col), { bold: true }) + HEADER_PAD
      widths.set(col, Math.max(widest, measureWidth(value, fmt) + CELL_PAD))
    }
    for (const [col, w] of widths) widths.set(col, clamp(Math.ceil(w), MIN_COL_W, MAX_COL_W))
    return widths
  }

  function heightOf(cells: readonly RowCell[]): number {
    const floor = rowFloor()
    let tallest = floor
    for (const cell of cells) {
      const fmt = o.formatAt(cell.id)
      tallest = Math.max(
        tallest,
        visualLines(cell.value, cell.col, fmt) * lineHeightFor(fmt) + ROW_PAD,
      )
    }
    return clamp(Math.ceil(tallest), floor, MAX_ROW_H)
  }

  function tallIn(cells: readonly RowCell[]): boolean {
    return cells.some(
      (cell) => isWrapText(o.formatAt(cell.id)) || String(cell.value).includes('\n'),
    )
  }

  const isFormula = (v: CellValue) => typeof v === 'string' && v.startsWith('=')
  const blank = (v: CellValue) => v == null || v === ''

  function measureRows(
    match: (row: number) => boolean,
    writes: PendingWrites = {},
    valueAt = o.valueAt,
  ) {
    const byRow = new Map<number, RowCell[]>()
    const add = (cell: RowCell) => {
      const list = byRow.get(cell.row)
      if (list) list.push(cell)
      else byRow.set(cell.row, [cell])
    }
    const written = new Map<string, CellValue>()
    for (const [id, value] of Object.entries(writes)) if (!isFormula(value)) written.set(id, value)
    for (const cell of cellsWhere((row) => match(row), valueAt)) {
      if (!written.has(cell.id)) add(cell)
    }
    for (const [id, value] of written) {
      const p = parseCellId(id)
      if (p && match(p.row) && !blank(value)) add({ id, row: p.row, col: p.col, value })
    }
    const out = new Map<number, { height: number; tall: boolean }>()
    for (const [row, cells] of byRow) out.set(row, { height: heightOf(cells), tall: tallIn(cells) })
    return out
  }

  function wrappedRows(cols: ReadonlySet<number>): number[] {
    if (!cols.size) return []
    const rows = new Set<number>()
    for (const cell of cellsWhere((_, col) => cols.has(col))) {
      if (isWrapText(o.formatAt(cell.id))) rows.add(cell.row)
    }
    return [...rows]
  }

  return { fitColWidths, measureRows, wrappedRows }
}
