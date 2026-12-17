import { cellId, cellKey, colLabel, parseCellId } from '../utils/cells.js'
import { deepClone } from '../utils/deep-clone.js'
import { isWrapText } from '../utils/text-wrap.js'
import { remapCellKeys, remapIndexKeys } from './ref-remap.js'
import type { CellPos, IndexMap } from './types.js'

export type Format = Record<string, unknown>

export interface FormatSheet {
  cells: Record<string, Format>
  cols: Record<number, Format>
  rows: Record<number, Format>
}

export type FormatsSnapshot = Record<string, FormatSheet>

export type FormatsEngine = ReturnType<typeof createFormatsEngine>

interface FormatEntry {
  id: string
  p: CellPos
  fmt: Format
}

function _entries(cells: Record<string, Format>, pred: (p: CellPos) => boolean): FormatEntry[] {
  return Object.entries(cells)
    .map(([id, fmt]) => ({ id, p: parseCellId(id), fmt }))
    .filter((e): e is FormatEntry => !!e.p && pred(e.p))
}

export interface FormatWrite {
  sheet: string
  layer: keyof FormatSheet
  key: string
  was: Format | undefined
  now: Format | undefined
}

function isFormat(value: unknown): value is Format {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function isFormatMap(value: unknown): value is Record<string, Format> {
  return isFormat(value) && Object.values(value).every(isFormat)
}

const MAX_COPIED_CELLS = 50000
const ROW_STRIDE = cellKey(1, 0)

function wraps(fmt: Format | undefined): boolean {
  if (!fmt) return false
  const { textWrap, wrapText } = fmt
  return isWrapText({
    textWrap: typeof textWrap === 'string' ? textWrap : undefined,
    wrapText: wrapText === true,
  })
}

function hasKey(keys: Float64Array, key: number): boolean {
  let lo = 0
  let hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (keys[mid]! < key) lo = mid + 1
    else hi = mid
  }
  return keys[lo] === key
}

interface WrapIndex {
  cells: { id: string; key: number }[]
  cols: Set<number>
  rows: Set<number>
}

function _plain(keys: readonly string[]): Format {
  return Object.fromEntries(keys.map((key) => [key, null]))
}

function _look({ hyperlink: _link, ...look }: Format): Format {
  return look
}

export function createFormatsEngine() {
  const store: FormatsSnapshot = {}
  let written: Map<string, Omit<FormatWrite, 'now'>> | null = null

  function _held(sheet: string, layer: keyof FormatSheet, key: string): Format | undefined {
    const layers = store[sheet]
    return layer === 'cells' ? layers?.cells[key] : layers?.[layer][Number(key)]
  }

  function _write(sheet: string, layer: keyof FormatSheet, at: string | number, format?: Format) {
    const key = String(at)
    const id = `${layer}|${key}|${sheet}`
    if (written && !written.has(id))
      written.set(id, { sheet, layer, key, was: _held(sheet, layer, key) })
    const held = ensure(sheet)[layer]
    if (format) Object.assign(held, { [key]: format })
    else Reflect.deleteProperty(held, key)
  }

  function trackWrites() {
    written = new Map()
    return (): FormatWrite[] => {
      const writes = [...(written?.values() ?? [])]
      written = new Map()
      return writes.map((write) => ({
        ...write,
        now: _held(write.sheet, write.layer, write.key),
      }))
    }
  }

  function ensure(sheet: string): FormatSheet {
    if (!store[sheet]) store[sheet] = { cells: {}, cols: {}, rows: {} }
    return store[sheet]
  }

  function _cell(id: string, sheet: string): Format {
    return store[sheet]?.cells?.[id] || {}
  }
  function _col(c: number, sheet: string): Format {
    return store[sheet]?.cols?.[c] || {}
  }
  function _row(r: number, sheet: string): Format {
    return store[sheet]?.rows?.[r] || {}
  }

  function _empty(o: Format | FormatSheet['cols']) {
    for (const _ in o) return false
    return true
  }

  function get(id: string, sheet = 'Sheet1') {
    const s = store[sheet]
    if (!s) return {}
    const cell = s.cells[id]
    if (_empty(s.cols) && _empty(s.rows)) return cell || {}
    const p = parseCellId(id)
    const col = p ? s.cols[p.col] : undefined
    const row = p ? s.rows[p.row] : undefined
    if (!col && !row) return cell || {}
    return { ...col, ...row, ...cell }
  }

  function getCellFormat(id: string, sheet = 'Sheet1') {
    return _cell(id, sheet)
  }

  function set(id: string, format: Format, sheet = 'Sheet1') {
    _write(sheet, 'cells', id, { ..._cell(id, sheet), ...format })
  }

  function replace(id: string, format: Format | null | undefined, sheet = 'Sheet1') {
    _write(sheet, 'cells', id, format && !_empty(format) ? { ...format } : undefined)
  }

  function toggle(id: string, key: string, sheet = 'Sheet1') {
    set(id, { [key]: !get(id, sheet)[key] }, sheet)
  }

  function clear(id: string, sheet = 'Sheet1') {
    if (store[sheet]) _write(sheet, 'cells', id)
  }

  function applyToRange(ids: readonly string[], format: Format, sheet = 'Sheet1') {
    for (const id of ids) set(id, format, sheet)
  }

  function toggleRange(ids: readonly string[], key: string, sheet = 'Sheet1') {
    const allOn = ids.every((id) => !!get(id, sheet)[key])
    applyToRange(ids, { [key]: !allOn }, sheet)
  }

  function getCol(c: number, sheet = 'Sheet1') {
    return _col(c, sheet)
  }
  function getRow(r: number, sheet = 'Sheet1') {
    return _row(r, sheet)
  }

  function setCol(c: number, format: Format, sheet = 'Sheet1') {
    _write(sheet, 'cols', c, { ..._col(c, sheet), ...format })
  }
  function setRow(r: number, format: Format, sheet = 'Sheet1') {
    _write(sheet, 'rows', r, { ..._row(r, sheet), ...format })
  }

  function replaceCol(c: number, format: Format | null | undefined, sheet = 'Sheet1') {
    _write(sheet, 'cols', c, format && !_empty(format) ? { ...format } : undefined)
  }
  function replaceRow(r: number, format: Format | null | undefined, sheet = 'Sheet1') {
    _write(sheet, 'rows', r, format && !_empty(format) ? { ...format } : undefined)
  }

  function applyToColumns(cols: readonly number[], format: Format, sheet = 'Sheet1') {
    for (const [key, value] of Object.entries(format))
      applyToRange(overridesInCols(cols, key, sheet), { [key]: value }, sheet)
    for (const c of cols) setCol(c, format, sheet)
  }
  function applyToRows(rows: readonly number[], format: Format, sheet = 'Sheet1') {
    for (const [key, value] of Object.entries(format))
      applyToRange(overridesInRows(rows, key, sheet), { [key]: value }, sheet)
    for (const r of rows) setRow(r, format, sheet)
  }

  const _has = (fmt: Format, key: string | null) =>
    key === null ? !_empty(fmt) : fmt[key] !== undefined

  function overridesInCols(
    cols: readonly number[],
    key: string | null,
    sheet = 'Sheet1',
  ): string[] {
    const s = store[sheet]
    if (!s) return []
    const inCols = new Set(cols)
    const ids = new Set(
      _entries(s.cells, (p) => inCols.has(p.col))
        .filter((e) => _has(e.fmt, key))
        .map((e) => e.id),
    )
    for (const [r, fmt] of Object.entries(s.rows))
      if (_has(fmt, key)) for (const c of cols) ids.add(cellId(Number(r), c))
    return [...ids]
  }
  function colKeys(sheet = 'Sheet1'): string[] {
    return Object.values(store[sheet]?.cols ?? {}).flatMap(Object.keys)
  }

  function overridesInRows(
    rows: readonly number[],
    key: string | null,
    sheet = 'Sheet1',
  ): string[] {
    const s = store[sheet]
    if (!s) return []
    const inRows = new Set(rows)
    return _entries(s.cells, (p) => inRows.has(p.row))
      .filter((e) => _has(e.fmt, key))
      .map((e) => e.id)
  }

  function toggleColumns(cols: readonly number[], key: string, sheet = 'Sheet1') {
    const allOn =
      cols.every((c) => !!_col(c, sheet)[key]) &&
      overridesInCols(cols, key, sheet).every((id) => !!get(id, sheet)[key])
    applyToColumns(cols, { [key]: !allOn }, sheet)
  }
  function toggleRows(rows: readonly number[], key: string, sheet = 'Sheet1') {
    const allOn =
      rows.every((r) => !!_row(r, sheet)[key]) &&
      overridesInRows(rows, key, sheet).every((id) => !!get(id, sheet)[key])
    applyToRows(rows, { [key]: !allOn }, sheet)
  }

  function clearColumns(cols: readonly number[], sheet = 'Sheet1') {
    const s = store[sheet]
    if (!s) return
    for (const c of cols) replaceCol(c, null, sheet)
    const inCols = new Set(cols)
    for (const { id } of _entries(s.cells, (p) => inCols.has(p.col))) clear(id, sheet)
    for (const [r, fmt] of Object.entries(s.rows)) {
      const plain = _plain(Object.keys(fmt))
      if (!_empty(plain)) for (const c of cols) set(cellId(Number(r), c), plain, sheet)
    }
  }
  function clearRows(rows: readonly number[], sheet = 'Sheet1') {
    const s = store[sheet]
    if (!s) return
    const inRows = new Set(rows)
    for (const { id } of _entries(s.cells, (p) => inRows.has(p.row))) clear(id, sheet)
    const plain = _plain(colKeys(sheet))
    for (const r of rows) replaceRow(r, plain, sheet)
  }

  function _shiftCells(
    sheet: string,
    pred: (p: CellPos) => boolean,
    newIdFn: (p: CellPos) => string,
    descending: boolean,
  ) {
    const cells = ensure(sheet).cells
    const entries = _entries(cells, pred)
    entries.sort((a, b) =>
      descending ? b.p.row - a.p.row || b.p.col - a.p.col : a.p.row - b.p.row || a.p.col - b.p.col,
    )
    for (const { id, p, fmt } of entries) {
      delete cells[id]
      const nid = newIdFn(p)
      if (nid) cells[nid] = fmt
    }
  }

  function _shiftAxis(axis: Record<number, Format>, at: number, delta: number) {
    const keys = Object.keys(axis)
      .map(Number)
      .filter((k) => k >= at)
    keys.sort((a, b) => (delta > 0 ? b - a : a - b))
    for (const k of keys) {
      const format = axis[k]
      if (!format) throw new Error('Axis format is missing')
      axis[k + delta] = format
      delete axis[k]
    }
  }

  function insertRow(atRow: number, sheet = 'Sheet1') {
    _shiftCells(
      sheet,
      (p) => p.row >= atRow,
      (p) => colLabel(p.col) + (p.row + 2),
      true,
    )
    _shiftAxis(ensure(sheet).rows, atRow, +1)
  }

  function deleteRow(atRow: number, sheet = 'Sheet1') {
    const s = ensure(sheet)
    for (const id of Object.keys(s.cells)) {
      const p = parseCellId(id)
      if (p && p.row === atRow) delete s.cells[id]
    }
    delete s.rows[atRow]
    _shiftCells(
      sheet,
      (p) => p.row > atRow,
      (p) => colLabel(p.col) + p.row,
      false,
    )
    _shiftAxis(s.rows, atRow + 1, -1)
  }

  function insertCol(atCol: number, sheet = 'Sheet1') {
    const s = ensure(sheet)
    const entries = _entries(s.cells, (p) => p.col >= atCol)
    entries.sort((a, b) => b.p.col - a.p.col)
    for (const { id, p, fmt } of entries) {
      delete s.cells[id]
      s.cells[colLabel(p.col + 1) + (p.row + 1)] = fmt
    }
    _shiftAxis(s.cols, atCol, +1)
  }

  function deleteCol(atCol: number, sheet = 'Sheet1') {
    const s = ensure(sheet)
    for (const id of Object.keys(s.cells)) {
      const p = parseCellId(id)
      if (p && p.col === atCol) delete s.cells[id]
    }
    delete s.cols[atCol]
    const entries = _entries(s.cells, (p) => p.col > atCol)
    entries.sort((a, b) => a.p.col - b.p.col)
    for (const { id, p, fmt } of entries) {
      delete s.cells[id]
      s.cells[colLabel(p.col - 1) + (p.row + 1)] = fmt
    }
    _shiftAxis(s.cols, atCol + 1, -1)
  }

  function remapCols(mapCol: IndexMap, sheet = 'Sheet1') {
    const s = ensure(sheet)
    s.cells = remapCellKeys(s.cells, mapCol, null)
    s.cols = remapIndexKeys(s.cols, mapCol)
  }

  function remapRows(mapRow: IndexMap, sheet = 'Sheet1') {
    const s = ensure(sheet)
    s.cells = remapCellKeys(s.cells, null, mapRow)
    s.rows = remapIndexKeys(s.rows, mapRow)
  }

  function copyRow(from: number, to: number, count: number, sheet = 'Sheet1') {
    const s = ensure(sheet)
    const cells = _entries(s.cells, (p) => p.row === from)
    const perCell = cells.length * count <= MAX_COPIED_CELLS
    for (let r = to; r < to + count; r++) {
      replaceRow(r, _look(_row(from, sheet)), sheet)
      if (perCell) for (const { p, fmt } of cells) _setLook(sheet, cellId(r, p.col), fmt)
    }
  }

  function copyCol(from: number, to: number, count: number, sheet = 'Sheet1') {
    const s = ensure(sheet)
    const cells = _entries(s.cells, (p) => p.col === from)
    const perCell = cells.length * count <= MAX_COPIED_CELLS
    for (let c = to; c < to + count; c++) {
      replaceCol(c, _look(_col(from, sheet)), sheet)
      if (perCell) for (const { p, fmt } of cells) _setLook(sheet, cellId(p.row, c), fmt)
    }
  }

  function setNumberFormats(
    axis: 'row' | 'col',
    at: number,
    count: number,
    numberFormats: ReadonlyMap<number, string>,
    sheet = 'Sheet1',
  ) {
    if (numberFormats.size * count > MAX_COPIED_CELLS) return
    for (let line = at; line < at + count; line++)
      for (const [across, numberFormat] of numberFormats)
        set(axis === 'row' ? cellId(line, across) : cellId(across, line), { numberFormat }, sheet)
  }

  function _setLook(sheet: string, id: string, fmt: Format) {
    const look = _look(fmt)
    if (!_empty(look)) _write(sheet, 'cells', id, look)
  }

  function snapshot() {
    return deepClone(store)
  }

  function load(sheet: string, formats: FormatSheet) {
    store[sheet] = formats
  }

  function restore(snap: Record<string, unknown> | null | undefined) {
    for (const k of Object.keys(store)) delete store[k]
    for (const [name, v] of Object.entries(snap || {})) {
      store[name] = _normalizeSheet(v)
    }
  }

  function _normalizeSheet(v: unknown): FormatSheet {
    if (isFormat(v) && (v.cells || v.cols || v.rows)) {
      const cells = v.cells || {}
      const cols = v.cols || {}
      const rows = v.rows || {}
      if (!isFormatMap(cells) || !isFormatMap(cols) || !isFormatMap(rows))
        throw new Error('Invalid layered formats')
      return { cells, cols, rows }
    }
    const cells = v || {}
    if (!isFormatMap(cells)) throw new Error('Invalid cell formats')
    return { cells, cols: {}, rows: {} }
  }

  function renameSheet(oldName: string, newName: string) {
    if (!store[oldName] || store[newName] || oldName === newName) return
    store[newName] = store[oldName]
    delete store[oldName]
  }

  function duplicateSheet(srcName: string, newName: string) {
    if (store[newName]) return
    store[newName] = deepClone(store[srcName] || { cells: {}, cols: {}, rows: {} })
  }

  function deleteSheet(name: string) {
    delete store[name]
  }

  function reorderSheets(orderedNames: readonly string[]) {
    const next: FormatsSnapshot = {}
    for (const name of orderedNames) if (store[name]) next[name] = store[name]
    for (const [name, formats] of Object.entries(store)) if (!next[name]) next[name] = formats
    for (const k of Object.keys(store)) delete store[k]
    for (const [k, v] of Object.entries(next)) store[k] = v
  }

  let revision = 0
  function changes<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
    return (...args) => {
      revision++
      return fn(...args)
    }
  }

  let wrapIndex: { sheet: string; revision: number; index: WrapIndex } | null = null
  function _wrapIndex(sheet: string): WrapIndex {
    if (wrapIndex?.sheet === sheet && wrapIndex.revision === revision) return wrapIndex.index
    const s = store[sheet]
    const index: WrapIndex = { cells: [], cols: new Set(), rows: new Set() }
    if (s) {
      for (const [id, fmt] of Object.entries(s.cells)) {
        const p = wraps(fmt) && parseCellId(id)
        if (p) index.cells.push({ id, key: cellKey(p.row, p.col) })
      }
      for (const [c, fmt] of Object.entries(s.cols)) if (wraps(fmt)) index.cols.add(Number(c))
      for (const [r, fmt] of Object.entries(s.rows)) if (wraps(fmt)) index.rows.add(Number(r))
    }
    wrapIndex = { sheet, revision, index }
    return index
  }

  let wrapped: { index: WrapIndex; keys: Float64Array; ids: readonly string[] } | null = null
  function wrappedCells(sheet: string, usedKeys: Float64Array): readonly string[] {
    const index = _wrapIndex(sheet)
    if (wrapped?.index === index && wrapped.keys === usedKeys) return wrapped.ids
    const ids: string[] = []
    for (const { id, key } of index.cells) if (hasKey(usedKeys, key)) ids.push(id)
    if (index.cols.size || index.rows.size) {
      for (const key of usedKeys) {
        const r = Math.floor(key / ROW_STRIDE)
        const c = key - r * ROW_STRIDE
        if (!index.cols.has(c) && !index.rows.has(r)) continue
        const id = cellId(r, c)
        if (!wraps(store[sheet]?.cells[id]) && wraps(get(id, sheet))) ids.push(id)
      }
    }
    wrapped = { index, keys: usedKeys, ids }
    return ids
  }

  return {
    get,
    getCellFormat,
    set: changes(set),
    replace: changes(replace),
    toggle: changes(toggle),
    clear: changes(clear),
    applyToRange: changes(applyToRange),
    toggleRange: changes(toggleRange),
    getCol,
    getRow,
    setCol: changes(setCol),
    setRow: changes(setRow),
    replaceCol: changes(replaceCol),
    replaceRow: changes(replaceRow),
    applyToColumns: changes(applyToColumns),
    applyToRows: changes(applyToRows),
    overridesInCols,
    colKeys,
    overridesInRows,
    toggleColumns: changes(toggleColumns),
    toggleRows: changes(toggleRows),
    clearColumns: changes(clearColumns),
    clearRows: changes(clearRows),
    insertRow: changes(insertRow),
    deleteRow: changes(deleteRow),
    insertCol: changes(insertCol),
    deleteCol: changes(deleteCol),
    remapCols: changes(remapCols),
    remapRows: changes(remapRows),
    copyRow: changes(copyRow),
    copyCol: changes(copyCol),
    setNumberFormats: changes(setNumberFormats),
    renameSheet: changes(renameSheet),
    duplicateSheet: changes(duplicateSheet),
    deleteSheet: changes(deleteSheet),
    reorderSheets: changes(reorderSheets),
    snapshot,
    load: changes(load),
    trackWrites,
    restore: changes(restore),
    wrappedCells,
  }
}
