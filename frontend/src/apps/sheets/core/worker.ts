import type { ExtendedCellStyle } from '@ironcalc/wasm'

import { cellKey, cellOfKey } from '../utils/cells.js'
import type { ViewportResult } from './client.js'
import { dayFirstCode, dayFirstShown, shownInput, toDayFirst } from './date-order.js'
import { MAX_FIND_RESULTS, MAX_VIEWPORT_CELLS } from './limits.js'
import { createWorkbook, WorkbookError, type Workbook } from './workbook.js'

export type ReadWhat = 'display' | 'input' | 'style' | 'numFmt'

export interface ApplyResult {
  id: string | null
  ok: boolean
  error?: string
}

export interface CellRead {
  row: number
  col: number
  display?: string
  input?: string
  style?: ExtendedCellStyle
  numFmt?: string
}

export interface ErrorBody {
  message: string
  command?: unknown
  fatal?: true
}

export type WorkerResponse =
  | { reqId: number; result: unknown }
  | { reqId: number; error: ErrorBody }

export interface WorkerHost {
  handle(request: unknown): WorkerResponse
}

class ProtocolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProtocolError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function field(obj: unknown, key: string): unknown {
  return isRecord(obj) ? obj[key] : undefined
}

function int(obj: unknown, key: string): number {
  const v = field(obj, key)
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    throw new ProtocolError(`"${key}" must be an integer >= 1`)
  }
  return v
}

function str(obj: unknown, key: string): string {
  const v = field(obj, key)
  if (typeof v !== 'string') throw new ProtocolError(`"${key}" must be a string`)
  return v
}

function optStr(obj: unknown, key: string): string | undefined {
  const v = field(obj, key)
  if (v === undefined) return undefined
  if (typeof v !== 'string') throw new ProtocolError(`"${key}" must be a string`)
  return v
}

function placeKey(row: number, col: number): number {
  return cellKey(row - 1, col - 1)
}

function placeOf(key: number): [row: number, col: number] {
  const { row, col } = cellOfKey(key)
  return [row + 1, col + 1]
}

function isCellList(v: unknown): v is number[] {
  return Array.isArray(v) && v.length % 2 === 0 && v.every((n) => Number.isInteger(n) && n >= 1)
}

export function bytesIn(response: WorkerResponse): ArrayBuffer[] {
  const bytes = 'result' in response ? field(response.result, 'bytes') : undefined
  return isBytes(bytes) && bytes.buffer instanceof ArrayBuffer ? [bytes.buffer] : []
}

function isBytes(v: unknown): v is Uint8Array {
  return Object.prototype.toString.call(v) === '[object Uint8Array]'
}

function isWasmTrap(e: unknown): boolean {
  return typeof WebAssembly !== 'undefined' && e instanceof WebAssembly.RuntimeError
}

class EngineBrokenError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EngineBrokenError'
  }
}

function errorBody(e: unknown): ErrorBody {
  if (e instanceof WorkbookError) {
    return e.command == null ? { message: e.message } : { message: e.message, command: e.command }
  }
  const message = e instanceof Error ? e.message : String(e)
  return isWasmTrap(e) || e instanceof EngineBrokenError ? { message, fatal: true } : { message }
}

function shownReads(
  w: Workbook,
  isDayFirst: boolean,
): Pick<Workbook, 'getDisplayValue' | 'getInput' | 'getStyle'> {
  if (isDayFirst) return dayFirstReads(w)
  return {
    getDisplayValue: (sheet, row, col) => w.getDisplayValue(sheet, row, col),
    getInput: (sheet, row, col) => shownInput(w.getInput(sheet, row, col), 'mdy'),
    getStyle: (sheet, row, col) => w.getStyle(sheet, row, col),
  }
}

function dayFirstReads(w: Workbook): Pick<Workbook, 'getDisplayValue' | 'getInput' | 'getStyle'> {
  return {
    getDisplayValue(sheet, row, col) {
      const shown = w.getDisplayValue(sheet, row, col)
      if (!/^\d{1,2}[-/.]\d/.test(shown) || !w.isNumber(sheet, row, col)) return shown
      return dayFirstShown(shown, w.getStyle(sheet, row, col).style.num_fmt)
    },
    getInput: (sheet, row, col) => shownInput(w.getInput(sheet, row, col), 'dmy'),
    getStyle(sheet, row, col) {
      const read = w.getStyle(sheet, row, col)
      return { ...read, style: { ...read.style, num_fmt: dayFirstCode(read.style.num_fmt) } }
    },
  }
}

export function createWorkerHost(open: typeof createWorkbook = createWorkbook): WorkerHost {
  let wb: Workbook | null = null
  let broken: string | null = null

  function workbook(): Workbook {
    if (broken) throw new EngineBrokenError(broken)
    if (!wb) throw new ProtocolError('workbook not initialised; send "init" first')
    return wb
  }

  function onInit(p: unknown) {
    const bytes = field(p, 'snapshotBytes')
    if (bytes != null && !isBytes(bytes)) {
      throw new ProtocolError('"snapshotBytes" must be a Uint8Array or null')
    }
    const opts: Parameters<typeof createWorkbook>[0] = { loadBytes: bytes ?? null }
    const name = optStr(p, 'name')
    const locale = optStr(p, 'locale')
    const timezone = optStr(p, 'timezone')
    if (name !== undefined) opts.name = name
    if (locale !== undefined) opts.locale = locale
    if (timezone !== undefined) opts.timezone = timezone
    wb = open(opts)
    watched = null
    return { version: wb.getVersion(), sheets: wb.getSheets() }
  }

  function onRestore(p: unknown) {
    const bytes = field(p, 'bytes')
    if (!isBytes(bytes)) throw new ProtocolError('"bytes" must be a Uint8Array')
    const startVersion = workbook().getVersion() + 1
    const dropDefinedNames = field(p, 'dropDefinedNames') === true
    wb = open({ loadBytes: bytes, startVersion, dropDefinedNames })
    return { version: wb.getVersion(), sheets: wb.getSheets() }
  }

  function onApply(p: unknown) {
    const w = workbook()
    const commands = field(p, 'commands')
    if (!Array.isArray(commands)) throw new ProtocolError('"commands" must be an array')
    const results: ApplyResult[] = commands.map((cmd) => {
      const id = field(cmd, 'id')
      const result: ApplyResult = { id: typeof id === 'string' ? id : null, ok: true }
      try {
        w.apply(cmd)
      } catch (e) {
        if (isWasmTrap(e)) throw e
        result.ok = false
        result.error = errorBody(e).message
      }
      return result
    })
    return { version: w.getVersion(), results, sheets: w.getSheets() }
  }

  function onReadViewport(p: unknown) {
    const w = workbook()
    const sheet = str(p, 'sheet')
    const r1 = int(p, 'r1'),
      c1 = int(p, 'c1'),
      r2 = int(p, 'r2'),
      c2 = int(p, 'c2')
    if (r2 < r1 || c2 < c1) throw new ProtocolError('empty range: r2 < r1 or c2 < c1')
    if ((r2 - r1 + 1) * (c2 - c1 + 1) > MAX_VIEWPORT_CELLS) {
      throw new ProtocolError(`range exceeds ${MAX_VIEWPORT_CELLS} cells`)
    }
    const includeStyles = field(p, 'includeStyles') === true
    const includeNumFmts = field(p, 'includeNumFmts') === true
    const includeInputs = field(p, 'includeInputs') === true
    const includeNumbers = field(p, 'includeNumbers') === true
    const read = shownReads(w, field(p, 'dayFirst') === true)

    const values: string[][] = []
    const styles: ExtendedCellStyle[][] = []
    const numFmts: string[][] = []
    const inputs: string[][] = []
    const numbers: number[] = []
    for (let r = r1; r <= r2; r++) {
      const valueRow: string[] = []
      const styleRow: ExtendedCellStyle[] = []
      const numFmtRow: string[] = []
      const inputRow: string[] = []
      for (let c = c1; c <= c2; c++) {
        valueRow.push(read.getDisplayValue(sheet, r, c))
        if (includeStyles || includeNumFmts) {
          const style = read.getStyle(sheet, r, c)
          if (includeStyles) styleRow.push(style)
          if (includeNumFmts) numFmtRow.push(style.style.num_fmt)
        }
        if (includeInputs) inputRow.push(read.getInput(sheet, r, c))
        if (includeNumbers && w.isNumber(sheet, r, c)) numbers.push(r - r1, c - c1)
      }
      values.push(valueRow)
      if (includeStyles) styles.push(styleRow)
      if (includeNumFmts) numFmts.push(numFmtRow)
      if (includeInputs) inputs.push(inputRow)
    }
    const result: ViewportResult = { values }
    if (includeStyles) result.styles = styles
    if (includeNumFmts) result.numFmts = numFmts
    if (includeInputs) result.inputs = inputs
    if (includeNumbers) result.numbers = numbers
    return result
  }

  function onReadCells(p: unknown) {
    const w = workbook()
    const sheet = str(p, 'sheet')
    const cells = field(p, 'cells')
    const what = field(p, 'what')
    if (!Array.isArray(cells)) throw new ProtocolError('"cells" must be an array')
    if (!Array.isArray(what)) throw new ProtocolError('"what" must be an array')
    const wantDisplay = what.includes('display')
    const wantInput = what.includes('input')
    const wantStyle = what.includes('style')
    const wantNumFmt = what.includes('numFmt')
    const read = shownReads(w, field(p, 'dayFirst') === true)

    return {
      cells: cells.map((cell: unknown): CellRead => {
        const row = int(cell, 'row'),
          col = int(cell, 'col')
        const out: CellRead = { row, col }
        if (wantDisplay) out.display = read.getDisplayValue(sheet, row, col)
        if (wantInput) out.input = read.getInput(sheet, row, col)
        if (wantStyle || wantNumFmt) {
          const style = read.getStyle(sheet, row, col)
          if (wantStyle) out.style = style
          if (wantNumFmt) out.numFmt = style.style.num_fmt
        }
        return out
      }),
    }
  }

  function onFindCells(p: unknown) {
    const shown = field(p, 'dayFirst') === true ? toDayFirst : undefined
    const limit = field(p, 'all') === true ? Infinity : MAX_FIND_RESULTS
    const cells = workbook().findInputs(str(p, 'sheet'), str(p, 'query'), limit, shown)
    return { cells }
  }

  function onFormulaCells(p: unknown) {
    return { cells: workbook().formulaCells(str(p, 'sheet')) }
  }

  function onUsedCells(p: unknown) {
    return { cells: workbook().usedCells(str(p, 'sheet')) }
  }

  function onUsedAndFormulaCells(p: unknown) {
    return workbook().usedAndFormulaCells(str(p, 'sheet'))
  }

  let watched: { sheet: string; shown: Map<number, string | null> } | null = null
  function onChangedDisplays(p: unknown) {
    const sheet = str(p, 'sheet')
    const cells = field(p, 'cells')
    if (cells !== undefined && !isCellList(cells))
      throw new ProtocolError('"cells" must be a list of row and column numbers')
    const changed: number[] = []
    if (watched?.sheet !== sheet) watched = { sheet, shown: new Map() }
    const { shown } = watched
    if (cells) {
      const next = new Map<number, string | null>()
      for (let i = 0; i < cells.length; i += 2) {
        const key = placeKey(cells[i]!, cells[i + 1]!)
        next.set(key, shown.get(key) ?? null)
      }
      for (const key of shown.keys()) if (!next.has(key)) changed.push(...placeOf(key))
      watched.shown = next
    }
    const w = workbook()
    for (const [key, was] of watched.shown) {
      const [row, col] = placeOf(key)
      const now = w.getDisplayValue(sheet, row, col)
      if (now === was) continue
      watched.shown.set(key, now)
      changed.push(row, col)
    }
    return { cells: changed }
  }

  function onRangeStats(p: unknown) {
    return workbook().rangeStats(
      str(p, 'sheet'),
      int(p, 'r1'),
      int(p, 'c1'),
      int(p, 'r2'),
      int(p, 'c2'),
    )
  }

  function onNumberSpan(p: unknown) {
    return workbook().numberSpan(
      str(p, 'sheet'),
      int(p, 'r1'),
      int(p, 'c1'),
      int(p, 'r2'),
      int(p, 'c2'),
    )
  }

  function onToBytes() {
    return { bytes: workbook().toBytes() }
  }

  function handle(request: unknown): WorkerResponse {
    const reqId = field(request, 'reqId')
    const id = typeof reqId === 'number' ? reqId : -1
    try {
      if (id === -1) throw new ProtocolError('"reqId" must be a number')
      const type = field(request, 'type')
      const payload = field(request, 'payload')
      switch (type) {
        case 'init':
          return { reqId: id, result: onInit(payload) }
        case 'apply':
          return { reqId: id, result: onApply(payload) }
        case 'readViewport':
          return { reqId: id, result: onReadViewport(payload) }
        case 'readCells':
          return { reqId: id, result: onReadCells(payload) }
        case 'restore':
          return { reqId: id, result: onRestore(payload) }
        case 'usedCells':
          return { reqId: id, result: onUsedCells(payload) }
        case 'usedAndFormulaCells':
          return { reqId: id, result: onUsedAndFormulaCells(payload) }
        case 'changedDisplays':
          return { reqId: id, result: onChangedDisplays(payload) }
        case 'rangeStats':
          return { reqId: id, result: onRangeStats(payload) }
        case 'numberSpan':
          return { reqId: id, result: onNumberSpan(payload) }
        case 'findCells':
          return { reqId: id, result: onFindCells(payload) }
        case 'formulaCells':
          return { reqId: id, result: onFormulaCells(payload) }
        case 'toBytes':
          return { reqId: id, result: onToBytes() }
        default:
          throw new ProtocolError(`unknown request type "${String(type)}"`)
      }
    } catch (e) {
      if (isWasmTrap(e)) broken = `IronCalc crashed: ${e instanceof Error ? e.message : String(e)}`
      return { reqId: id, error: errorBody(e) }
    }
  }

  return { handle }
}
