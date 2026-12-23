import { Model, type InitOutput } from '@ironcalc/wasm'

import { isDateDifference, isDateFormat } from '../core/date-diff'
import { percentFormatFor } from '../core/percent-format'
import { typedCurrency, withSymbol } from '../core/typed-currency'
import { GRID, type Axis } from './ids'
import { isFormula } from './refs'

export const GENERAL = 'general'

const LANGUAGE = 'en'
const HISTORY_CELLS = 100_000
const NUMBER_CELL = 1
const TEXT_CELL = 2
const PLAIN_WORDS = /^(?!true$|false$)[a-z]+(?: [a-z]+)*$/i
const PLAIN_NUMBER = /^-?\d{1,15}(?:\.\d{1,9})?$/
const KEPT_DIGITS = 15
const TEXT_OR_LONG_NUMBER =
  /"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![\p{Alphabetic}\p{N}_.])[\d.]{16,}(?:e[+-]?\d+)?/giu

const RESERVED_PER_CELL = 352
const RESERVED_MAX = 256 * 1024 * 1024
const ALIGN = 8

export function reserveMemory(
  wasm: Pick<InitOutput, '__wbindgen_malloc' | '__wbindgen_free'>,
  cells: number,
): void {
  const bytes = Math.min(Math.max(0, cells) * RESERVED_PER_CELL, RESERVED_MAX)
  if (bytes === 0) return
  wasm.__wbindgen_free(wasm.__wbindgen_malloc(bytes, ALIGN), bytes, ALIGN)
}

export function isPlain(text: string): boolean {
  if (text.length > 16 || !PLAIN_NUMBER.test(text)) return PLAIN_WORDS.test(text)
  return text === '0' || (Math.abs(Number(text)) >= 0.001 && String(Number(text)) === text)
}

function withKeptDigits(formula: string): string {
  return formula.replace(TEXT_OR_LONG_NUMBER, (part) => {
    const number = Number(Number(part).toPrecision(KEPT_DIGITS))
    return Number.isFinite(number) ? String(number) : part
  })
}

export function losesDigits(formula: string): boolean {
  return withKeptDigits(formula) !== formula
}

export function changesWhenShifted(text: string): boolean {
  return /^'|%/.test(text) || text.replace(/\D/g, '').length > 15
}

export interface Cell {
  sheet: number
  row: number
  col: number
}

interface Typed {
  numFmt: string
  kept: string
  fillsCells: boolean
}

export type Span = [row: number, col: number]

export class Engine {
  isCalculated: boolean
  isFillOrderStale = false
  private model: Model
  private written = 0

  constructor(bytes: Uint8Array | null) {
    this.model = bytes
      ? Model.fromBytes(bytes, LANGUAGE)
      : new Model('Workbook', LANGUAGE, 'UTC', LANGUAGE)
    this.model.pauseEvaluation()
    this.isCalculated = bytes !== null
  }

  free(): void {
    this.model.free()
  }

  toBytes(): Uint8Array {
    return this.model.toBytes()
  }

  forgetHistory(): void {
    const bytes = this.toBytes()
    this.model.free()
    this.model = Model.fromBytes(bytes, LANGUAGE)
    this.model.pauseEvaluation()
    this.written = 0
    this.isFillOrderStale = false
  }

  trimHistory(): void {
    if (this.written >= HISTORY_CELLS) this.forgetHistory()
  }

  evaluate(): void {
    this.model.evaluate()
    this.isCalculated = true
  }

  content({ sheet, row, col }: Cell): string {
    return this.model.getCellContent(sheet, row + 1, col + 1)
  }

  shown({ sheet, row, col }: Cell): string {
    return this.model.getFormattedCellValue(sheet, row + 1, col + 1)
  }

  isText({ sheet, row, col }: Cell): boolean {
    return this.model.getCellType(sheet, row + 1, col + 1) === TEXT_CELL
  }

  isNumber({ sheet, row, col }: Cell): boolean {
    return this.model.getCellType(sheet, row + 1, col + 1) === NUMBER_CELL
  }

  spilledFrom({ sheet, row, col }: Cell): Span | null {
    const shape = this.model.getCellArrayStructure(sheet, row + 1, col + 1)
    if (typeof shape !== 'object') return null
    const anchor =
      'DynamicChild' in shape ? shape.DynamicChild : 'ArrayChild' in shape ? shape.ArrayChild : null
    return anchor && [anchor[0] - 1, anchor[1] - 1]
  }

  spills(cell: Cell): boolean {
    const size = this.filledBy(cell)
    return (!!size && size[0] * size[1] > 1) || this.shown(cell) === '#SPILL!'
  }

  private filledBy({ sheet, row, col }: Cell): Span | null {
    const shape = this.model.getCellArrayStructure(sheet, row + 1, col + 1)
    if (typeof shape !== 'object' || !('DynamicAnchor' in shape)) return null
    const [width, height] = shape.DynamicAnchor
    return [height, width]
  }

  takeBackFilled(cell: Cell, numFmt: string): void {
    const size = this.filledBy(cell)
    if (!size || size[0] * size[1] === 1) return
    const text = this.content(cell)
    const [row, col] = [cell.row + 1, cell.col + 1]
    this.model.rangeClearContents(cell.sheet, row, col, row, col)
    this.model.rangeClearAll(cell.sheet, row, col, row + size[0] - 1, col + size[1] - 1)
    this.written += size[0] * size[1]
    this.enter(cell, text)
    if (this.numFmt(cell) !== numFmt) this.setNumFmt(cell, numFmt)
  }

  columnsWithData(sheet: number, row: number): number[] {
    return Array.from(this.model.getColumnsWithData(sheet, row + 1), (col) => col - 1)
  }

  rowsWithData(sheet: number, col: number): number[] {
    return Array.from(this.model.getRowsWithData(sheet, col + 1), (row) => row - 1)
  }

  lastRowWithData(sheet: number, col: number): number {
    let last = -1
    for (const row of this.model.getRowsWithData(sheet, col + 1)) last = Math.max(last, row - 1)
    return last
  }

  numFmt({ sheet, row, col }: Cell): string {
    return this.model.getCellStyle(sheet, row + 1, col + 1).style.num_fmt
  }

  setNumFmt({ sheet, row, col }: Cell, numFmt: string): void {
    const area = { sheet, row: row + 1, column: col + 1, width: 1, height: 1 }
    this.model.updateRangeStyle(area, 'num_fmt', numFmt)
  }

  type(cell: Cell, text: string, asFormat: string | null, was: string): Typed {
    if (was !== GENERAL) this.setNumFmt(cell, GENERAL)
    const currency = typedCurrency(text)
    this.enter(cell, currency ? currency.input : text)
    if (isPlain(text)) {
      if (asFormat !== null && asFormat !== GENERAL) this.setNumFmt(cell, asFormat)
      return { numFmt: asFormat ?? GENERAL, kept: text, fillsCells: false }
    }
    const kept = this.content(cell)
    if (isFormula(kept) && kept !== text) this.enter(cell, kept)
    const typed = this.numFmt(cell)
    const numFmt = asFormat ?? this.formatTyped(cell, text, typed, currency?.symbol)
    if (numFmt !== typed) this.setNumFmt(cell, numFmt)
    return { numFmt, kept, fillsCells: isFormula(kept) && this.filledBy(cell) !== null }
  }

  private enter(cell: Cell, text: string): void {
    const { sheet, row, col } = cell
    const mayBeFormula = /^[=+-]/.test(text) && Number.isNaN(Number(text))
    const input = mayBeFormula ? withKeptDigits(text) : text
    this.model.setUserInput(sheet, row + 1, col + 1, input)
    if (input !== text && !isFormula(this.content(cell)))
      this.model.setUserInput(sheet, row + 1, col + 1, text)
    this.written++
  }

  private formatTyped(cell: Cell, text: string, typed: string, symbol?: string): string {
    if (symbol) return typed.includes('$') ? withSymbol(typed, symbol) : typed
    if (!isFormula(text)) return typed
    const numFmtAt = (tab: string | null, row: number, column: number) => {
      const sheet = tab === null ? cell.sheet : this.sheetNamed(tab)
      return sheet < 0 ? GENERAL : this.model.getCellStyle(sheet, row, column).style.num_fmt
    }
    if (typed === GENERAL) return percentFormatFor(text, numFmtAt) ?? typed
    return isDateFormat(typed) && isDateDifference(text, numFmtAt) ? GENERAL : typed
  }

  private sheetNamed(name: string): number {
    return this.sheets().findIndex((sheet) => sheet.name.toLowerCase() === name.toLowerCase())
  }

  clear(cell: Cell): void {
    if (this.spilledFrom(cell)) return
    const [row, col] = [cell.row + 1, cell.col + 1]
    if (this.filledBy(cell)) this.model.rangeClearContents(cell.sheet, row, col, row, col)
    this.wipe(cell)
  }

  clearAll(cells: readonly Cell[]): boolean[] {
    const wiped = cells.map((cell) => {
      if (this.spilledFrom(cell)) return false
      const [row, col] = [cell.row + 1, cell.col + 1]
      if (this.filledBy(cell)) this.model.rangeClearContents(cell.sheet, row, col, row, col)
      return true
    })
    const lines = new Map<string, Cell[]>()
    cells.forEach((cell, i) => {
      if (!wiped[i]) return
      const key = `${cell.sheet}|${cell.col}`
      const line = lines.get(key)
      if (line) line.push(cell)
      else lines.set(key, [cell])
    })
    for (const line of lines.values()) {
      line.sort((a, b) => a.row - b.row)
      let first = line[0]
      for (const [i, cell] of line.entries()) {
        const next = line[i + 1]
        if (!first || (next && next.row <= cell.row + 1)) continue
        this.model.rangeClearAll(
          cell.sheet,
          first.row + 1,
          cell.col + 1,
          cell.row + 1,
          cell.col + 1,
        )
        first = next
      }
    }
    return wiped
  }

  edgeCells(sheet: number, axis: Axis, count: number): Cell[] {
    const cells: Cell[] = []
    for (let line = GRID[axis] - count; line < GRID[axis]; line++)
      if (axis === 'row')
        for (const col of this.columnsWithData(sheet, line)) cells.push({ sheet, row: line, col })
      else for (const row of this.rowsWithData(sheet, line)) cells.push({ sheet, row, col: line })
    return cells
  }

  wipe({ sheet, row, col }: Cell): void {
    this.model.rangeClearAll(sheet, row + 1, col + 1, row + 1, col + 1)
  }

  insertLines(sheet: number, axis: Axis, pos: number, count: number): void {
    if (axis === 'row') this.model.insertRows(sheet, pos + 1, count)
    else this.model.insertColumns(sheet, pos + 1, count)
  }

  deleteLines(sheet: number, axis: Axis, pos: number, count: number): void {
    if (axis === 'row') this.model.deleteRows(sheet, pos + 1, count)
    else this.model.deleteColumns(sheet, pos + 1, count)
  }

  moveLines(sheet: number, axis: Axis, pos: number, count: number, by: number): void {
    if (axis === 'row') this.model.moveRows(sheet, pos + 1, count, by)
    else this.model.moveColumns(sheet, pos + 1, count, by)
  }

  sheets(): { name: string; sheet_id: number }[] {
    return this.model.getWorksheetsProperties()
  }

  addSheet(name: string, copyOf: number | null, at: number): void {
    const had = new Set(this.sheets().map((sheet) => sheet.sheet_id))
    if (copyOf === null) this.model.newSheet()
    else this.model.duplicateSheet(copyOf)
    const made = this.sheets().findIndex((sheet) => !had.has(sheet.sheet_id))
    this.model.renameSheet(made, name)
    for (const { name: defined, scope } of this.model.getDefinedNameList())
      if (scope != null) this.model.deleteDefinedName(defined, scope)
    if (made !== at) this.moveSheet(made, at)
    this.isCalculated = true
  }

  deleteSheet(sheet: number): void {
    this.model.deleteSheet(sheet)
    this.isCalculated = true
  }

  renameSheet(sheet: number, name: string): void {
    this.model.renameSheet(sheet, name)
    this.isCalculated = true
  }

  moveSheet(from: number, to: number): void {
    this.model.setSelectedSheet(0)
    this.model.moveSheet(from, to)
    this.isCalculated = true
  }

  names(): Map<string, { name: string; formula: string }> {
    return new Map(
      this.model
        .getDefinedNameList()
        .map(({ name, formula }) => [name.toLowerCase(), { name, formula }]),
    )
  }

  defineName(name: string, formula: string): void {
    const first = this.sheets()[0]?.name ?? ''
    this.model.newDefinedName(name, null, `'${first.replace(/'/g, "''")}'!$A$1`)
    this.model.updateDefinedName(name, null, name, null, formula)
    this.isCalculated = true
  }

  updateName(name: string, to: string, formula: string): void {
    this.model.updateDefinedName(name, null, to, null, formula)
    this.isCalculated = true
  }

  deleteName(name: string): void {
    this.model.deleteDefinedName(name, null)
    this.isCalculated = true
  }
}
