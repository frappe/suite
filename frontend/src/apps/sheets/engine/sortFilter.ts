import { swapDayMonth } from '../core/date-order.js'
import { cellId } from '../utils/cells.js'
import { deepClone } from '../utils/deep-clone.js'
import { dateSerialFromShown, displayNumber } from '../utils/format-number.js'
import { adjustFormula } from './formula-adjust.js'
import { remapIndexKeys, remapRect } from './ref-remap.js'
import { withTypedFormat } from './typed-formats.js'
import type { CellPort, IndexMap, Rect, SortRequest } from './types.js'

export type FilterOperator = 'contains' | 'equals' | 'gt' | 'lt' | 'empty' | 'notempty' | 'inSet'

export interface FilterSpec {
  operator: FilterOperator | string
  value?: unknown
  values?: string[]
}

export interface SheetFilter {
  range: Rect | null
  byCol: Record<string, FilterSpec>
}

export type SortFilterSnapshot = Record<string, SheetFilter>

export type SortFilter = ReturnType<typeof createSortFilter>

const HEADER_PROBE_ROWS = 256

const TOTALS_FORMULA =
  /^=\s*(?:SUM|SUBTOTAL|AVERAGE|COUNT|COUNTA|MIN|MAX|PRODUCT)\(\s*(?:\d+\s*,\s*)?\$?([A-Z]+)\$?(\d+)\s*:\s*\$?([A-Z]+)\$?(\d+)\s*\)\s*$/i

interface SortPort extends CellPort {
  sort?(request: SortRequest): boolean
}

export function createSortFilter(cells: SortPort, isDayFirst = () => false) {
  const _byShet: SortFilterSnapshot = {}
  const _shown: Record<string, { rect: Rect; rows: string[][]; codes?: string[][] | undefined }> =
    {}

  function _entry(sn: string): SheetFilter {
    if (!_byShet[sn]) _byShet[sn] = { range: null, byCol: {} }
    return _byShet[sn]
  }

  function _inCols(colIdx: number, range: Rect) {
    return colIdx >= range.c0 && colIdx <= range.c1
  }

  async function refresh(sheetName: string) {
    const range = getRange(sheetName)
    if (!range) {
      delete _shown[sheetName]
      return
    }
    const rect = { ...range }
    const { displays, numFmts } = await cells.read(sheetName, rect, { numFmts: true })
    const now = getRange(sheetName)
    if (
      !now ||
      now.r0 !== rect.r0 ||
      now.r1 !== rect.r1 ||
      now.c0 !== rect.c0 ||
      now.c1 !== rect.c1
    )
      return
    _shown[sheetName] = { rect, rows: displays, codes: numFmts }
  }

  function _shownAt(sheetName: string, r: number, c: number) {
    const s = _shown[sheetName]
    if (!s) return ''
    return String(s.rows[r - s.rect.r0]?.[c - s.rect.c0] ?? '')
  }

  function _codeAt(sheetName: string, r: number, c: number) {
    const s = _shown[sheetName]
    return s?.codes?.[r - s.rect.r0]?.[c - s.rect.c0] ?? ''
  }
  function _asNumber(v: string, code: string) {
    const n = displayNumber(v)
    if (!isNaN(n)) return n
    return dateSerialFromShown(
      v,
      /^\d{4}[-/.]/.test(v.trim())
        ? 'yyyy-mm-dd'
        : code || (isDayFirst() ? 'd/m/yyyy' : 'm/d/yyyy'),
    )
  }
  function _compare(sheetName: string, r: number, c: number, spec: string) {
    const shown = _shownAt(sheetName, r, c)
    const code = _codeAt(sheetName, r, c)
    const serial = dateSerialFromShown(shown, code)
    const cell = isNaN(serial) ? displayNumber(shown) : serial
    return cell - _asNumber(spec, isNaN(serial) ? '' : code)
  }

  async function sort(colIndex: number, dir: 'asc' | 'desc' = 'asc', sheetName: string) {
    const range = getRange(sheetName)
    if (!range || range.r1 <= range.r0) return null
    const rect = { r0: range.r0 + 1, c0: range.c0, r1: range.r1, c1: range.c1 }
    const { inputs } = await cells.read(sheetName, rect)
    return sortRows(rect, colIndex, dir, sheetName, { totals: _isTotalsRow(inputs, rect) })
  }

  async function guessSortRows(rect: Rect, sheetName: string) {
    const [top, bottom] = await Promise.all([
      cells.read(sheetName, { ...rect, r1: rect.r0 }),
      rect.r1 - rect.r0 >= 2 ? cells.read(sheetName, { ...rect, r0: rect.r1 }) : null,
    ])
    const first = top.inputs[0]
    const last = bottom?.inputs[0]
    return {
      header: await _headerOverRows(first, rect, sheetName),
      totals: _isTotalsLast(last, rect),
    }
  }

  async function _headerOverRows(first: string[] | undefined, rect: Rect, sheetName: string) {
    if (!_headerShaped(first)) return false
    for (let r0 = rect.r0 + 1, rows = HEADER_PROBE_ROWS; r0 <= rect.r1; r0 += rows, rows *= 8) {
      const part = { ...rect, r0, r1: Math.min(rect.r1, r0 + rows - 1) }
      if (_looksLikeHeader(first, (await cells.read(sheetName, part)).displays)) return true
    }
    return false
  }

  async function sortRows(
    rect: Rect,
    colIndex: number,
    dir: 'asc' | 'desc',
    sheetName: string,
    { header = false, totals = false } = {},
  ) {
    if (!_inCols(colIndex, rect) || rect.r1 < rect.r0) return null
    const read = await cells.read(sheetName, rect, { numFmts: true })
    const skip = header ? 1 : 0
    const end = read.inputs.length - (totals ? 1 : 0)
    const displays = read.displays.slice(skip, end)
    const inputs = read.inputs
      .slice(skip, end)
      .map((row, i) => row.map((input, c) => withTypedFormat(input, displays[i]?.[c] ?? '')))
    const numFmts = read.numFmts?.slice(skip, end)
    const r0 = rect.r0 + skip
    if (inputs.length < 2) return null
    const sorted = { ...rect, r0, r1: r0 + inputs.length - 1 }
    if (cells.sort?.({ sheet: sheetName, rect: sorted, col: colIndex, dir })) return null
    const key = colIndex - rect.c0
    const shown = (i: number) => {
      const s = displays[i]?.[key] ?? ''
      const serial = dateSerialFromShown(s, numFmts?.[i]?.[key])
      return isNaN(serial) ? s : serial
    }
    const order = inputs.map((_, i) => i)
    order.sort((a, b) => _cmp(shown(a), shown(b), dir))
    const before: Record<string, string> = {}
    const after: Record<string, string> = {}
    order.forEach((from, to) => {
      for (let c = rect.c0; c <= rect.c1; c++) {
        before[cellId(r0 + to, c)] = inputs[to]?.[c - rect.c0] ?? ''
        const v = inputs[from]?.[c - rect.c0] ?? ''
        after[cellId(r0 + to, c)] = v.startsWith('=')
          ? adjustFormula(v, to - from, 0, { keepOffSheet: true })
          : v
      }
    })
    cells.write(sheetName, after)
    return { before, after, order, rect: sorted }
  }

  function _headerShaped(first: string[] | undefined): first is string[] {
    if (!first) return false
    if (first.filter((v) => v === '').length > 1) return false
    return !first.some((v) => v.startsWith('=') || _isShownNumber(v))
  }

  function _looksLikeHeader(first: string[] | undefined, below: string[][]) {
    if (!below.length || !_headerShaped(first)) return false
    return first.some((v, c) => v !== '' && below.some((row) => _isShownNumber(row[c] ?? '')))
  }

  function _isShownNumber(value: string) {
    return value.trim() !== '' && !isNaN(displayNumber(value))
  }

  function _isTotalsRow(inputs: string[][], rect: Rect) {
    return inputs.length >= 3 && _isTotalsLast(inputs.at(-1), rect)
  }

  function _isTotalsLast(last: string[] | undefined, rect: Rect) {
    if (!last) return false
    const isTotal = (v: string, i: number) => _totalsColumn(v) === cellId(rect.r1 - 1, rect.c0 + i)
    if (!last.some(isTotal)) return false
    return last.every((v, i) => isTotal(v, i) || !(v.startsWith('=') || _isShownNumber(v)))
  }

  function _totalsColumn(input: string) {
    const match = TOTALS_FORMULA.exec(input)
    if (!match) return null
    const [, firstColumn = '', , lastColumn = '', lastRow] = match
    const sameColumn = firstColumn.toUpperCase() === lastColumn.toUpperCase()
    return sameColumn ? `${lastColumn.toUpperCase()}${lastRow}` : null
  }

  function _cmp(av: string | number, bv: string | number, dir: 'asc' | 'desc') {
    if (av === '' && bv === '') return 0
    if (av === '') return 1
    if (bv === '') return -1
    const an = displayNumber(av),
      bn = displayNumber(bv)
    const cmp = !isNaN(an) && !isNaN(bn) ? an - bn : String(av).localeCompare(String(bv))
    return dir === 'asc' ? cmp : -cmp
  }

  function setRange(range: Rect | null | undefined, sheetName: string) {
    const e = _entry(sheetName)
    if (!range) {
      e.range = null
      e.byCol = {}
      return
    }
    const r = { ...range }
    e.range = r
    for (const k of Object.keys(e.byCol)) {
      if (!_inCols(parseInt(k, 10), r)) delete e.byCol[k]
    }
  }

  function getRange(sheetName: string) {
    return _byShet[sheetName]?.range || null
  }

  function clearRange(sheetName: string) {
    if (_byShet[sheetName]) _byShet[sheetName] = { range: null, byCol: {} }
  }

  function hasFilter(sheetName: string) {
    return !!getRange(sheetName)
  }

  function setFilter(colId: number, spec: FilterSpec, sheetName: string) {
    const e = _entry(sheetName)
    if (!e.range || !_inCols(colId, e.range)) return
    e.byCol[colId] = _inDateOrder(spec)
  }

  function _inDateOrder(spec: FilterSpec): FilterSpec {
    if (!isDayFirst()) return spec
    const out = { ...spec }
    if (typeof spec.value === 'string') out.value = swapDayMonth(spec.value)
    if (spec.values) out.values = spec.values.map(swapDayMonth)
    return out
  }

  function clearFilter(colId: number, sheetName: string) {
    if (_byShet[sheetName]) delete _byShet[sheetName].byCol[colId]
  }

  function clearAll(sheetName: string) {
    if (_byShet[sheetName]) _byShet[sheetName].byCol = {}
  }

  function getFilterConfig(sheetName: string): Record<string, FilterSpec> {
    const byCol = Object.entries(_byShet[sheetName]?.byCol ?? {})
    return Object.fromEntries(byCol.map(([col, spec]) => [col, _inDateOrder(spec)]))
  }

  function _rowFails(sheetName: string, r: number, entries: [string, FilterSpec][]) {
    for (const [colId, spec] of entries) {
      const cellVal = _shownAt(sheetName, r, parseInt(colId))
      const specVal = String(spec.value ?? '')
      const op = spec.operator
      if (op === 'contains' && !cellVal.toLowerCase().includes(specVal.toLowerCase())) return true
      else if (op === 'equals' && cellVal !== specVal) return true
      else if (op === 'gt' && !(_compare(sheetName, r, +colId, specVal) > 0)) return true
      else if (op === 'lt' && !(_compare(sheetName, r, +colId, specVal) < 0)) return true
      else if (op === 'empty' && cellVal !== '') return true
      else if (op === 'notempty' && cellVal === '') return true
      else if (op === 'inSet' && !(spec.values || []).includes(cellVal)) return true
    }
    return false
  }

  function getHeader(colIdx: number, sheetName: string) {
    const range = getRange(sheetName)
    return range ? _shownAt(sheetName, range.r0, colIdx) : ''
  }

  function getColumnValues(colIdx: number, sheetName: string) {
    const range = getRange(sheetName)
    if (!range || !_inCols(colIdx, range)) return []
    const seen = new Set<string>()
    for (let r = range.r0 + 1; r <= range.r1; r++) seen.add(_shownAt(sheetName, r, colIdx))
    return _listed(seen)
  }

  async function readColumnValues(colIdx: number, sheetName: string) {
    const range = getRange(sheetName)
    if (!range || !_inCols(colIdx, range) || range.r1 <= range.r0) return []
    const rect = { r0: range.r0 + 1, c0: colIdx, r1: range.r1, c1: colIdx }
    const { displays } = await cells.read(sheetName, rect)
    const seen = new Set<string>()
    for (let i = 0; i <= rect.r1 - rect.r0; i++) seen.add(String(displays[i]?.[0] ?? ''))
    return _listed(seen)
  }

  function _listed(seen: Set<string>) {
    return [...seen].sort((a, b) => {
      if (a === '' && b !== '') return -1
      if (b === '' && a !== '') return 1
      const an = displayNumber(a),
        bn = displayNumber(b)
      if (!isNaN(an) && !isNaN(bn)) return an - bn
      return a.localeCompare(b)
    })
  }

  function computeHiddenRows(sheetName: string) {
    const hidden = new Set<number>()
    const e = _byShet[sheetName]
    if (!e?.range) return hidden
    const entries = Object.entries(getFilterConfig(sheetName))
    if (!entries.length) return hidden
    for (let ri = e.range.r0 + 1; ri <= e.range.r1; ri++) {
      if (_rowFails(sheetName, ri, entries)) hidden.add(ri)
    }
    return hidden
  }

  function insertRow(atRow: number, sheetName: string) {
    const e = _byShet[sheetName]
    if (!e?.range) return
    if (atRow <= e.range.r0) e.range.r0++
    if (atRow <= e.range.r1) e.range.r1++
  }

  function deleteRow(atRow: number, sheetName: string) {
    const e = _byShet[sheetName]
    if (!e?.range) return
    if (atRow < e.range.r0) e.range.r0--
    if (atRow <= e.range.r1) e.range.r1--
    if (e.range.r1 < e.range.r0) clearRange(sheetName)
  }

  function insertCol(atCol: number, sheetName: string) {
    const e = _byShet[sheetName]
    if (!e?.range) return
    if (atCol <= e.range.c0) e.range.c0++
    if (atCol <= e.range.c1) e.range.c1++
    e.byCol = _shiftByColKeys(e.byCol, atCol, +1)
  }

  function deleteCol(atCol: number, sheetName: string) {
    const e = _byShet[sheetName]
    if (!e?.range) return
    if (atCol < e.range.c0) e.range.c0--
    if (atCol <= e.range.c1) e.range.c1--
    if (e.range.c1 < e.range.c0) {
      clearRange(sheetName)
      return
    }
    delete e.byCol[atCol]
    e.byCol = _shiftByColKeys(e.byCol, atCol, -1)
  }

  function remapCols(mapCol: IndexMap, sheetName: string) {
    const e = _byShet[sheetName]
    if (!e?.range) return
    const rect = remapRect(e.range, mapCol, null)
    if (!rect) {
      clearRange(sheetName)
      return
    }
    e.range = rect
    e.byCol = remapIndexKeys(e.byCol, mapCol)
    for (const k of Object.keys(e.byCol)) if (!_inCols(parseInt(k, 10), rect)) delete e.byCol[k]
  }

  function remapRows(mapRow: IndexMap, sheetName: string) {
    const e = _byShet[sheetName]
    if (!e?.range) return
    const rect = remapRect(e.range, null, mapRow)
    if (!rect) {
      clearRange(sheetName)
      return
    }
    e.range = rect
  }

  function _shiftByColKeys(byCol: Record<string, FilterSpec>, atCol: number, delta: number) {
    const next: Record<string, FilterSpec> = {}
    for (const [k, v] of Object.entries(byCol)) {
      const ci = parseInt(k, 10)
      if (delta > 0 && ci >= atCol) next[ci + 1] = v
      else if (delta < 0 && ci > atCol) next[ci - 1] = v
      else next[ci] = v
    }
    return next
  }

  function renameSheet(oldName: string, newName: string) {
    if (!_byShet[oldName] || _byShet[newName] || oldName === newName) return
    _byShet[newName] = _byShet[oldName]
    delete _byShet[oldName]
  }

  function deleteSheet(name: string) {
    delete _byShet[name]
  }

  function duplicateSheet(srcName: string, newName: string) {
    if (_byShet[newName]) return
    _byShet[newName] = deepClone(_byShet[srcName] || { range: null, byCol: {} })
  }

  function snapshot() {
    return deepClone(_byShet)
  }

  function restore(snap: SortFilterSnapshot | null | undefined) {
    for (const k of Object.keys(_byShet)) delete _byShet[k]
    if (snap) for (const [k, v] of Object.entries(snap)) _byShet[k] = v
  }

  return {
    refresh,
    sort,
    sortRows,
    guessSortRows,
    setFilter,
    clearFilter,
    clearAll,
    getFilterConfig,
    computeHiddenRows,
    getColumnValues,
    readColumnValues,
    getHeader,
    setRange,
    getRange,
    clearRange,
    hasFilter,
    insertRow,
    deleteRow,
    insertCol,
    deleteCol,
    remapCols,
    remapRows,
    renameSheet,
    deleteSheet,
    duplicateSheet,
    snapshot,
    restore,
  }
}

export function formatsAfterSort<F>(
  order: number[],
  rect: Rect,
  before: Record<string, F | null | undefined>,
) {
  const out: Record<string, F | null> = {}
  order.forEach((from, to) => {
    for (let c = rect.c0; c <= rect.c1; c++) {
      const src = before[cellId(rect.r0 + from, c)]
      out[cellId(rect.r0 + to, c)] = src && Object.keys(src).length ? src : null
    }
  })
  return out
}
