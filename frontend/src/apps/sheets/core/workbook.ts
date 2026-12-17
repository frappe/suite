import { Model, type ExtendedCellStyle } from '@ironcalc/wasm'

import { deleteMap, insertMap, moveBy } from '../engine/ref-remap.js'
import type { IndexMap } from '../engine/types.js'
import { displayNumber } from '../utils/format-number.js'
import { CommandTypes, validateCommand, type Command, type CommandType } from './commands.js'
import { isDateDifference, isDateFormat } from './date-diff.js'
import { keepRangesForMove, shrinkRangesForDelete, type LineSpan } from './delete-ranges.js'
import { MAX_ROWS } from './limits.js'
import { percentFormatFor } from './percent-format.js'
import { typedCurrency, withSymbol } from './typed-currency.js'

const LANGUAGE = 'en'

export interface WorkbookErrorOptions {
  command?: unknown
  cause?: unknown
}

export class WorkbookError extends Error {
  command: unknown

  constructor(message: string, { command = null, cause = null }: WorkbookErrorOptions = {}) {
    super(message, { cause })
    this.name = 'WorkbookError'
    this.command = command
  }
}

function messageOf(e: unknown): string {
  if (e instanceof Error && e.message) return e.message
  return String(e)
}

function asWorkbookError(e: unknown, command: unknown): WorkbookError {
  if (e instanceof WorkbookError) {
    if (command && !e.command) e.command = command
    return e
  }
  return new WorkbookError(messageOf(e), { command, cause: e })
}

const MULTI_CALL: ReadonlySet<CommandType> = new Set<CommandType>([
  CommandTypes.batch,
  CommandTypes.setFrozen,
  CommandTypes.setRangeStyle,
  CommandTypes.addSheet,
  CommandTypes.duplicateSheet,
  CommandTypes.setDefinedName,
])

export interface CreateWorkbookOptions {
  loadBytes?: Uint8Array | null
  name?: string
  locale?: string
  timezone?: string
  startVersion?: number
  dropDefinedNames?: boolean
}

export interface VersionResult {
  version: number
}

export interface FoundCell {
  row: number
  col: number
  input: string
}

export interface RangeStats {
  count: number
  numCount: number
  sum: number
}

export interface NumberSpan {
  min: number
  max: number
  count: number
}

const NUMBER_CELL = 1
const TEXT_CELL = 2

export function numberFromShown(shown: string): number {
  const t = shown.replace(/[,\s$€£¥₹]/g, '')
  return t.endsWith('%') ? parseFloat(t) / 100 : parseFloat(t)
}

export interface Workbook {
  apply(cmd: unknown): VersionResult
  undo(): VersionResult
  redo(): VersionResult
  canUndo(): boolean
  canRedo(): boolean
  getDisplayValue(sheet: string, row: number, col: number): string
  getInput(sheet: string, row: number, col: number): string
  getStyle(sheet: string, row: number, col: number): ExtendedCellStyle
  isNumber(sheet: string, row: number, col: number): boolean
  getSheets(): string[]
  getFrozen(sheet: string): { rows: number; cols: number }
  getColumnWidth(sheet: string, col: number): number
  getRowHeight(sheet: string, row: number): number
  findInputs(
    sheet: string,
    query: string,
    limit: number,
    shown?: (input: string) => string,
  ): FoundCell[]
  formulaCells(sheet: string): FoundCell[]
  usedCells(sheet: string): number[]
  usedAndFormulaCells(sheet: string): { cells: number[]; formulas: number[] }
  rangeStats(sheet: string, r1: number, c1: number, r2: number, c2: number): RangeStats
  numberSpan(sheet: string, r1: number, c1: number, r2: number, c2: number): NumberSpan
  toBytes(): Uint8Array
  getVersion(): number
}

export function createWorkbook({
  loadBytes = null,
  name = 'Workbook',
  locale = 'en',
  timezone = 'UTC',
  startVersion = 0,
  dropDefinedNames = false,
}: CreateWorkbookOptions = {}): Workbook {
  let model: Model
  try {
    model = loadBytes
      ? Model.fromBytes(loadBytes, LANGUAGE)
      : new Model(name, locale, timezone, LANGUAGE)
    if (dropDefinedNames)
      for (const { name, scope } of model.getDefinedNameList()) model.deleteDefinedName(name, scope)
  } catch (e) {
    throw asWorkbookError(e, null)
  }

  let version = startVersion

  let formulaRowBound: number | null = loadBytes ? null : 0
  let inBatch = false
  const raiseFormulaRowBound = (row: number) => {
    if (formulaRowBound !== null) formulaRowBound = Math.max(formulaRowBound, row)
  }

  let inputRowBound: number | null = loadBytes ? null : 0
  const raiseInputRowBound = (row: number) => {
    inputRowBound = Math.max(inputRows(), row)
  }

  function inputRows(): number {
    if (inputRowBound === null) {
      inputRowBound = 0
      model.getWorksheetsProperties().forEach((_, sheet) => {
        for (let row = MAX_ROWS; row > inputRowBound!; row--) {
          if (model.getFirstNonEmptyInRowAfterColumn(sheet, row, 0) === undefined) continue
          inputRowBound = row
          break
        }
      })
    }
    return inputRowBound
  }

  function scanCells(idx: number, visit: (row: number, col: number, input: string) => unknown) {
    let last = inputRows()
    for (let row = 1; row <= last; row++) {
      for (const col of model.getColumnsWithData(idx, row)) {
        const input = model.getCellContent(idx, row, col)
        if (input === '') continue
        if (input.startsWith('=')) last = Math.max(last, anchoredEnd(idx, row, col))
        if (visit(row, col, input)) return
      }
    }
  }

  function anchoredEnd(idx: number, row: number, col: number): number {
    const shape = model.getCellArrayStructure(idx, row, col)
    const size =
      typeof shape === 'object' &&
      ('ArrayAnchor' in shape
        ? shape.ArrayAnchor
        : 'DynamicAnchor' in shape
          ? shape.DynamicAnchor
          : null)
    return size ? Math.min(MAX_ROWS, row + size[1] - 1) : 0
  }

  function eachFilledCell(
    idx: number,
    r1: number,
    c1: number,
    r2: number,
    c2: number,
    visit: (row: number, col: number) => void,
  ): void {
    const top = Math.max(1, r1)
    let bottom = Math.min(r2, MAX_ROWS)
    if (bottom - top + 1 > inputRows()) bottom = Math.min(bottom, lastCellRow(idx))
    for (let row = top; row <= bottom; row++) {
      for (const col of model.getColumnsWithData(idx, row)) {
        if (col < c1 || col > c2 || model.getCellContent(idx, row, col) === '') continue
        visit(row, col)
      }
    }
  }

  function lastCellRow(idx: number): number {
    const bound = inputRows()
    let last = bound
    for (let row = 1; row <= bound; row++) {
      for (const col of model.getColumnsWithData(idx, row)) {
        if (model.getCellContent(idx, row, col).startsWith('='))
          last = Math.max(last, anchoredEnd(idx, row, col))
      }
    }
    return last
  }

  function refSheetIndex(name: string): number {
    const lc = name.toLowerCase()
    return model.getWorksheetsProperties().findIndex((p) => p.name.toLowerCase() === lc)
  }

  function sheetIndex(sheetName: string): number {
    const i = model.getWorksheetsProperties().findIndex((p) => p.name === sheetName)
    if (i === -1) throw new WorkbookError(`unknown sheet "${sheetName}"`)
    return i
  }

  function scopeIndex(scope: string | null | undefined): number | null {
    return scope == null ? null : sheetIndex(scope)
  }

  function read<T>(fn: () => T): T {
    try {
      return fn()
    } catch (e) {
      throw asWorkbookError(e, null)
    }
  }

  function restore(bytes: Uint8Array): void {
    try {
      const fresh = Model.fromBytes(bytes, LANGUAGE)
      model.free()
      model = fresh
    } catch {}
  }

  function apply(input: unknown): VersionResult {
    let cmd: Command
    try {
      cmd = validateCommand(input)
    } catch (e) {
      throw asWorkbookError(e, input)
    }
    const snapshot = MULTI_CALL.has(cmd.type) ? model.toBytes() : null
    try {
      inputRows()
      applyOne(cmd)
    } catch (e) {
      if (snapshot) restore(snapshot)
      throw asWorkbookError(e, cmd)
    }
    version += 1
    return { version }
  }

  function setInput(si: number, row: number, col: number, input: string): void {
    const area = { sheet: si, row, column: col, width: 1, height: 1 }
    const numFmt = (sheet: string | null, r: number, c: number) => {
      const at = sheet == null ? si : refSheetIndex(sheet)
      return at === -1 ? 'general' : model.getCellStyle(at, r, c).style.num_fmt
    }
    const currency = typedCurrency(input)
    if (!/^general$/i.test(numFmt(null, row, col)))
      model.updateRangeStyle(area, 'num_fmt', 'general')
    model.setUserInput(si, row, col, currency ? currency.input : input)
    if (!currency && !input.startsWith('=')) return
    const fmt = numFmt(null, row, col)
    if (currency) {
      if (fmt.includes('$'))
        model.updateRangeStyle(area, 'num_fmt', withSymbol(fmt, currency.symbol))
      return
    }
    if (/^general$/i.test(fmt)) {
      const percent = percentFormatFor(input, numFmt)
      if (percent) model.updateRangeStyle(area, 'num_fmt', percent)
    } else if (isDateFormat(fmt) && isDateDifference(input, numFmt)) {
      model.updateRangeStyle(area, 'num_fmt', 'general')
    }
  }

  type Span = Omit<LineSpan, 'formulaSheet'>

  function insertSpan(span: Span): void {
    const si = sheetIndex(span.sheet)
    shiftLines(span, insertMap(span.at, span.count), [], () =>
      span.axis === 'row'
        ? model.insertRows(si, span.at, span.count)
        : model.insertColumns(si, span.at, span.count),
    )
  }

  function deleteSpan(span: Span): void {
    const si = sheetIndex(span.sheet)
    const last = span.at + span.count - 1
    const fixes = rangeFixes(
      (formula, formulaSheet) => shrinkRangesForDelete(formula, { ...span, formulaSheet }),
      (sheet, row, col) => {
        const pos = span.axis === 'row' ? row : col
        return sheet === si && pos >= span.at && pos <= last
      },
    )
    shiftLines(span, deleteMap(span.at, span.count), fixes, () =>
      span.axis === 'row'
        ? model.deleteRows(si, span.at, span.count)
        : model.deleteColumns(si, span.at, span.count),
    )
  }

  function moveSpan(span: Span & { delta: number }): void {
    const { sheet, axis, at, count, delta } = span
    const si = sheetIndex(sheet)
    const fixes = rangeFixes((formula, formulaSheet) =>
      keepRangesForMove(formula, { ...span, formulaSheet }),
    )
    shiftLines(span, moveBy(at, count, delta), fixes, () =>
      axis === 'row'
        ? model.moveRows(si, at, count, delta)
        : model.moveColumns(si, at, count, delta),
    )
  }

  function shiftLines(span: Span, map: IndexMap, fixes: RangeFix[], shift: () => void): void {
    const si = sheetIndex(span.sheet)
    const texts = shiftedTexts(si, span.axis, map)
    if (!fixes.length && !texts.length) return shift()
    const pause = !inBatch
    if (pause) model.pauseEvaluation()
    let done = 0
    try {
      for (const f of fixes) {
        setFormula(f, f.after)
        done++
      }
      shift()
      done = 0
      for (const t of texts) model.setUserInput(si, t.row, t.col, t.input)
    } catch (e) {
      for (const f of fixes.slice(0, done)) setFormula(f, f.before)
      throw e
    } finally {
      if (pause) {
        model.resumeEvaluation()
        model.evaluate()
      }
    }
  }

  function shiftedTexts(si: number, axis: Span['axis'], map: IndexMap): FoundCell[] {
    const texts: FoundCell[] = []
    scanCells(si, (row, col, input) => {
      if (!input.startsWith("'") || !isTypedText(si, row, col)) return
      const from = axis === 'row' ? row : col
      const to = map(from)
      if (to == null || to === from) return
      texts.push(axis === 'row' ? { row: to, col, input } : { row, col: to, input })
    })
    return texts
  }

  function isTypedText(si: number, row: number, col: number): boolean {
    return (
      model.getCellType(si, row, col) === TEXT_CELL &&
      model.getCellArrayStructure(si, row, col) === 'SingleCell'
    )
  }

  interface RangeFix {
    sheet: number
    row: number
    col: number
    before: string
    after: string
  }

  function rangeFixes(
    rewrite: (formula: string, formulaSheet: string) => string,
    skip: (sheet: number, row: number, col: number) => boolean = () => false,
  ): RangeFix[] {
    const fixes: RangeFix[] = []
    const lastRow = formulaRowBound ?? inputRows()
    let lastFormulaRow = 0
    model.getWorksheetsProperties().forEach(({ name }, sheet) => {
      for (let row = 1; row <= lastRow; row++) {
        if (model.getFirstNonEmptyInRowAfterColumn(sheet, row, 0) === undefined) continue
        for (const col of model.getColumnsWithData(sheet, row)) {
          const before = model.getCellContent(sheet, row, col)
          if (!before.startsWith('=')) continue
          lastFormulaRow = row
          if (!before.includes(':') || skip(sheet, row, col)) continue
          const after = rewrite(before, name)
          if (after !== before) fixes.push({ sheet, row, col, before, after })
        }
      }
    })
    formulaRowBound = lastFormulaRow
    return fixes
  }

  function setFormula(f: RangeFix, input: string): void {
    const shape = model.getCellArrayStructure(f.sheet, f.row, f.col)
    if (typeof shape === 'object' && 'ArrayAnchor' in shape) {
      const [width, height] = shape.ArrayAnchor
      model.rangeClearContents(f.sheet, f.row, f.col, f.row + height - 1, f.col + width - 1)
      model.setUserArrayFormula(f.sheet, f.row, f.col, width, height, input)
    } else {
      model.setUserInput(f.sheet, f.row, f.col, input)
    }
  }

  function applyOne(cmd: Command): void {
    switch (cmd.type) {
      case CommandTypes.setInput: {
        const p = cmd.payload
        raiseFormulaRowBound(p.row)
        raiseInputRowBound(p.row)
        setInput(sheetIndex(p.sheet), p.row, p.col, p.input)
        return
      }
      case CommandTypes.setArrayFormula: {
        const p = cmd.payload
        raiseFormulaRowBound(p.row)
        raiseInputRowBound(p.row)
        model.setUserArrayFormula(
          sheetIndex(p.sheet),
          p.row,
          p.col,
          p.width ?? 1,
          p.height ?? 1,
          p.input,
        )
        return
      }
      case CommandTypes.clearContents: {
        const {
          sheet,
          range: { r1, c1, r2, c2 },
        } = cmd.payload
        model.rangeClearContents(sheetIndex(sheet), r1, c1, r2, c2)
        return
      }
      case CommandTypes.setRangeStyle: {
        const {
          sheet,
          range: { r1, c1, r2, c2 },
          style,
        } = cmd.payload
        const area = {
          sheet: sheetIndex(sheet),
          row: r1,
          column: c1,
          width: c2 - c1 + 1,
          height: r2 - r1 + 1,
        }
        for (const [path, value] of Object.entries(style)) {
          model.updateRangeStyle(area, path, String(value))
        }
        return
      }
      case CommandTypes.setColumnsWidth: {
        const p = cmd.payload
        model.setColumnsWidth(sheetIndex(p.sheet), p.c1, p.c2, p.width)
        return
      }
      case CommandTypes.setRowsHeight: {
        const p = cmd.payload
        model.setRowsHeight(sheetIndex(p.sheet), p.r1, p.r2, p.height)
        return
      }
      case CommandTypes.insertRows: {
        const p = cmd.payload
        if (formulaRowBound !== null) formulaRowBound += p.count
        inputRowBound = Math.min(MAX_ROWS, inputRows() + p.count)
        insertSpan({ sheet: p.sheet, axis: 'row', at: p.row, count: p.count })
        return
      }
      case CommandTypes.deleteRows: {
        const p = cmd.payload
        deleteSpan({ sheet: p.sheet, axis: 'row', at: p.row, count: p.count })
        return
      }
      case CommandTypes.insertColumns: {
        const p = cmd.payload
        insertSpan({ sheet: p.sheet, axis: 'col', at: p.col, count: p.count })
        return
      }
      case CommandTypes.deleteColumns: {
        const p = cmd.payload
        deleteSpan({ sheet: p.sheet, axis: 'col', at: p.col, count: p.count })
        return
      }
      case CommandTypes.moveRows: {
        const p = cmd.payload
        const lowest = p.row + p.count - 1 + Math.max(0, p.delta)
        moveSpan({ sheet: p.sheet, axis: 'row', at: p.row, count: p.count, delta: p.delta })
        raiseFormulaRowBound(lowest)
        raiseInputRowBound(lowest)
        return
      }
      case CommandTypes.moveColumns: {
        const p = cmd.payload
        moveSpan({ sheet: p.sheet, axis: 'col', at: p.col, count: p.count, delta: p.delta })
        return
      }
      case CommandTypes.setFrozen: {
        const p = cmd.payload
        const idx = sheetIndex(p.sheet)
        model.setFrozenRowsCount(idx, p.rows)
        model.setFrozenColumnsCount(idx, p.cols)
        return
      }
      case CommandTypes.addSheet: {
        model.newSheet()
        if (cmd.payload.name) {
          model.renameSheet(model.getWorksheetsProperties().length - 1, cmd.payload.name)
        }
        return
      }
      case CommandTypes.deleteSheet:
        model.deleteSheet(sheetIndex(cmd.payload.sheet))
        return
      case CommandTypes.renameSheet:
        model.renameSheet(sheetIndex(cmd.payload.sheet), cmd.payload.name)
        return
      case CommandTypes.duplicateSheet: {
        const p = cmd.payload
        const before = new Set(model.getWorksheetsProperties().map((s) => s.name))
        model.duplicateSheet(sheetIndex(p.sheet))
        if (p.name) {
          const i = model.getWorksheetsProperties().findIndex((s) => !before.has(s.name))
          model.renameSheet(i, p.name)
        }
        return
      }
      case CommandTypes.moveSheet:
        model.moveSheet(sheetIndex(cmd.payload.sheet), cmd.payload.index)
        return
      case CommandTypes.setDefinedName: {
        const p = cmd.payload
        const scope = scopeIndex(p.scope)
        const existing = model
          .getDefinedNameList()
          .find((d) => d.name === p.name && (d.scope ?? null) === scope)
        if (existing) model.updateDefinedName(p.name, scope, p.name, scope, p.formula)
        else model.newDefinedName(p.name, scope, p.formula)
        return
      }
      case CommandTypes.deleteDefinedName: {
        const p = cmd.payload
        const scope = scopeIndex(p.scope)
        const held = model
          .getDefinedNameList()
          .some((d) => d.name === p.name && (d.scope ?? null) === scope)
        if (held) model.deleteDefinedName(p.name, scope)
        return
      }
      case CommandTypes.batch: {
        model.pauseEvaluation()
        inBatch = true
        try {
          for (const sub of cmd.payload.commands) applyOne(sub)
        } finally {
          inBatch = false
          model.resumeEvaluation()
        }
        model.evaluate()
        return
      }
    }
  }

  function undo(): VersionResult {
    if (!read(() => model.canUndo())) return { version }
    read(() => model.undo())
    formulaRowBound = null
    version += 1
    return { version }
  }

  function redo(): VersionResult {
    if (!read(() => model.canRedo())) return { version }
    read(() => model.redo())
    formulaRowBound = null
    version += 1
    return { version }
  }

  return {
    apply,
    undo,
    redo,
    canUndo: () => read(() => model.canUndo()),
    canRedo: () => read(() => model.canRedo()),
    getDisplayValue: (sheet, row, col) =>
      read(() => model.getFormattedCellValue(sheetIndex(sheet), row, col)),
    getInput: (sheet, row, col) => read(() => model.getCellContent(sheetIndex(sheet), row, col)),
    getStyle: (sheet, row, col) => read(() => model.getCellStyle(sheetIndex(sheet), row, col)),
    isNumber: (sheet, row, col) =>
      read(() => {
        const idx = sheetIndex(sheet)
        return (
          model.getCellContent(idx, row, col) !== '' &&
          model.getCellType(idx, row, col) === NUMBER_CELL
        )
      }),
    getSheets: () => read(() => model.getWorksheetsProperties().map((p) => p.name)),
    getFrozen: (sheet) =>
      read(() => {
        const idx = sheetIndex(sheet)
        return { rows: model.getFrozenRowsCount(idx), cols: model.getFrozenColumnsCount(idx) }
      }),
    getColumnWidth: (sheet, col) => read(() => model.getColumnWidth(sheetIndex(sheet), col)),
    getRowHeight: (sheet, row) => read(() => model.getRowHeight(sheetIndex(sheet), row)),
    findInputs: (sheet, query, limit, shown = (input) => input) =>
      read(() => {
        const found: FoundCell[] = []
        const q = query.toLowerCase()
        if (!q) return found
        scanCells(sheetIndex(sheet), (row, col, saved) => {
          const input = shown(saved)
          if (input.toLowerCase().includes(q)) found.push({ row, col, input })
          return found.length >= limit
        })
        return found
      }),
    formulaCells: (sheet) =>
      read(() => {
        const found: FoundCell[] = []
        scanCells(sheetIndex(sheet), (row, col, input) => {
          if (input.startsWith('=')) found.push({ row, col, input })
        })
        return found
      }),
    usedCells: (sheet) =>
      read(() => {
        const out: number[] = []
        scanCells(sheetIndex(sheet), (row, col) => {
          out.push(row, col)
        })
        return out
      }),
    usedAndFormulaCells: (sheet) =>
      read(() => {
        const cells: number[] = []
        const formulas: number[] = []
        scanCells(sheetIndex(sheet), (row, col, input) => {
          cells.push(row, col)
          if (input.startsWith('=')) formulas.push(row, col)
        })
        return { cells, formulas }
      }),
    rangeStats: (sheet, r1, c1, r2, c2) =>
      read(() => {
        const idx = sheetIndex(sheet)
        const stats: RangeStats = { count: 0, numCount: 0, sum: 0 }
        eachFilledCell(idx, r1, c1, r2, c2, (row, col) => {
          stats.count++
          if (model.getCellType(idx, row, col) !== NUMBER_CELL) return
          const shown = model.getFormattedCellValue(idx, row, col)
          const dateLike = /\d[-/]\d|[A-Za-z]{3}/.test(shown)
          if (dateLike && isDateFormat(model.getCellStyle(idx, row, col).style.num_fmt)) return
          const n = numberFromShown(shown)
          if (Number.isFinite(n)) {
            stats.numCount++
            stats.sum += n
          }
        })
        return stats
      }),
    numberSpan: (sheet, r1, c1, r2, c2) =>
      read(() => {
        const idx = sheetIndex(sheet)
        const span: NumberSpan = { min: 0, max: 0, count: 0 }
        eachFilledCell(idx, r1, c1, r2, c2, (row, col) => {
          const n = displayNumber(model.getFormattedCellValue(idx, row, col))
          if (isNaN(n)) return
          if (span.count === 0 || n < span.min) span.min = n
          if (span.count === 0 || n > span.max) span.max = n
          span.count++
        })
        return span
      }),
    toBytes: () => read(() => model.toBytes()),
    getVersion: () => version,
  }
}
