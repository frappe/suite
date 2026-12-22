export interface Cell {
  r: number
  c: number
}

export type SelMode = 'cell' | 'col' | 'row' | 'all'

export interface SelectionState {
  anchor: Cell
  head: Cell
  mode: SelMode
}

export interface ViewSnapshot {
  colW: { [col: number]: number }
  rowH: { [row: number]: number }
  freezeRows: number
  freezeCols: number
  hiddenRows: number[]
  hiddenCols: number[]
  totalRows: number
  totalCols: number
  zoom: number
  manualRows?: number[]
  defaultRowH?: number
  defaultColW?: number
}

export type IndexMap = (i: number) => number | null | undefined

export const DEFAULT_COL_W = 100
export const DEFAULT_ROW_H = 26
export const DEFAULT_FONT_SIZE = 13
export const DEFAULT_TOTAL_ROWS = 1000
export const DEFAULT_TOTAL_COLS = 26
export const MIN_COL_W = 30
export const MIN_ROW_H = 16
export const MIN_ZOOM = 0.5
export const MAX_ZOOM = 2.5

export interface ViewModel {
  readonly colW: { readonly [col: number]: number }
  readonly rowH: { readonly [row: number]: number }
  readonly fitRowH: { readonly [row: number]: number }
  readonly scroll: { x: number; y: number }
  readonly freeze: { readonly rows: number; readonly cols: number }
  readonly hiddenRows: ReadonlySet<number>
  readonly hiddenCols: ReadonlySet<number>
  readonly filterHiddenRows: ReadonlySet<number>
  readonly manualRows: ReadonlySet<number>
  readonly sel: SelectionState
  readonly totalRows: number
  readonly totalCols: number
  readonly zoom: number
  readonly defaultRowHeight: number
  readonly defaultColWidth: number
  readonly sizesRevision: number

  colWidth(c: number): number
  rowHeight(r: number): number
  setColWidth(c: number, w: number): void
  setRowHeight(r: number, h: number): void
  setRowManual(r: number, manual: boolean): void
  setRowFit(r: number, h: number | null): void
  shiftCols(at: number, delta: number): void
  shiftRows(at: number, delta: number): void
  remapCols(map: IndexMap): void
  remapRows(map: IndexMap): void
  setFreeze(rows: number, cols: number): void
  setHiddenRows(rows: Iterable<number>): void
  setHiddenCols(cols: Iterable<number>): void
  setFilterHiddenRows(rows: Iterable<number>): void
  setTotalRows(n: number): void
  setTotalCols(n: number): void
  setZoom(z: number): void

  serialize(): ViewSnapshot
  restore(
    snap: Partial<ViewSnapshot> | null | undefined,
    opts?: { keepFits?: boolean; keepFilter?: boolean },
  ): void
}

type Sizes = { [i: number]: number }

function replace(set: Set<number>, items: Iterable<number>): void {
  set.clear()
  for (const i of items) set.add(i)
}

function clearSizes(sizes: Sizes): void {
  for (const k of Object.keys(sizes)) delete sizes[Number(k)]
}

function entries(sizes: Sizes): [number, number][] {
  return Object.entries(sizes).map(([k, v]): [number, number] => [Number(k), v])
}

function shiftSizes(sizes: Sizes, at: number, delta: number): void {
  const moving = entries(sizes)
    .filter(([i]) => i >= at)
    .sort((a, b) => (delta > 0 ? b[0] - a[0] : a[0] - b[0]))
  for (const [i, v] of moving) {
    delete sizes[i]
    if (i + delta >= 0) sizes[i + delta] = v
  }
}

function shiftSet(set: Set<number>, at: number, delta: number): void {
  const marks: Sizes = {}
  for (const i of set) marks[i] = 1
  shiftSizes(marks, at, delta)
  replace(set, Object.keys(marks).map(Number))
}

function remapSet(set: Set<number>, map: IndexMap): void {
  const old = [...set]
  set.clear()
  for (const i of old) {
    const n = map(i)
    if (n != null && n >= 0) set.add(n)
  }
}

function remap(sizes: Sizes, hidden: Set<number>, map: IndexMap): void {
  const old = entries(sizes)
  clearSizes(sizes)
  for (const [i, v] of old) {
    const n = map(i)
    if (n != null && n >= 0) sizes[n] = v
  }
  const oldHidden = [...hidden]
  hidden.clear()
  for (const i of oldHidden) {
    const n = map(i)
    if (n != null && n >= 0) hidden.add(n)
  }
}

const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z))
const clampTotal = (n: number): number => Math.max(1, Math.floor(n))
const sheetDefault = (v: unknown, grid: number, min: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.max(min, Math.round(v)) : grid

export function createViewModel(): ViewModel {
  const colW: Sizes = {}
  const rowH: Sizes = {}
  const fitRowH: Sizes = {}
  const scroll = { x: 0, y: 0 }
  const freeze = { rows: 0, cols: 0 }
  const hiddenRows = new Set<number>()
  const hiddenCols = new Set<number>()
  const filterHiddenRows = new Set<number>()
  const manualRows = new Set<number>()
  const sel: SelectionState = { anchor: { r: 0, c: 0 }, head: { r: 0, c: 0 }, mode: 'cell' }
  let totalRows = DEFAULT_TOTAL_ROWS
  let totalCols = DEFAULT_TOTAL_COLS
  let zoom = 1
  let defaultRowH = DEFAULT_ROW_H
  let defaultColW = DEFAULT_COL_W
  let sizesRevision = 0

  return {
    colW,
    rowH,
    fitRowH,
    scroll,
    freeze,
    hiddenRows,
    hiddenCols,
    filterHiddenRows,
    manualRows,
    sel,
    get totalRows() {
      return totalRows
    },
    get totalCols() {
      return totalCols
    },
    get zoom() {
      return zoom
    },
    get defaultRowHeight() {
      return defaultRowH
    },
    get defaultColWidth() {
      return defaultColW
    },
    get sizesRevision() {
      return sizesRevision
    },

    colWidth: (c) => colW[c] ?? defaultColW,
    rowHeight: (r) =>
      (manualRows.has(r) ? rowH[r] : (fitRowH[r] ?? rowH[r])) ?? fitRowH[r] ?? defaultRowH,
    setColWidth(c, w) {
      colW[c] = Math.max(MIN_COL_W, w)
      sizesRevision++
    },
    setRowHeight(r, h) {
      rowH[r] = Math.max(MIN_ROW_H, h)
      sizesRevision++
    },
    setRowManual(r, manual) {
      if (manual) manualRows.add(r)
      else manualRows.delete(r)
    },
    setRowFit(r, h) {
      if (h == null) delete fitRowH[r]
      else fitRowH[r] = Math.max(MIN_ROW_H, h)
      sizesRevision++
    },
    shiftCols(at, delta) {
      shiftSizes(colW, at, delta)
      sizesRevision++
    },
    shiftRows(at, delta) {
      shiftSizes(rowH, at, delta)
      shiftSizes(fitRowH, at, delta)
      shiftSet(manualRows, at, delta)
      sizesRevision++
    },
    remapCols(map) {
      remap(colW, hiddenCols, map)
      sizesRevision++
    },
    remapRows(map) {
      remap(rowH, hiddenRows, map)
      remap(fitRowH, new Set(), map)
      remapSet(manualRows, map)
      sizesRevision++
    },

    setFreeze(rows, cols) {
      freeze.rows = rows || 0
      freeze.cols = cols || 0
      scroll.x = 0
      scroll.y = 0
    },
    setHiddenRows(rows) {
      replace(hiddenRows, rows)
      sizesRevision++
    },
    setHiddenCols(cols) {
      replace(hiddenCols, cols)
      sizesRevision++
    },
    setFilterHiddenRows(rows) {
      replace(filterHiddenRows, rows)
      sizesRevision++
    },
    setTotalRows(n) {
      totalRows = clampTotal(n)
    },
    setTotalCols(n) {
      totalCols = clampTotal(n)
    },
    setZoom(z) {
      zoom = clampZoom(z)
    },

    serialize() {
      const snap: ViewSnapshot = {
        colW: { ...colW },
        rowH: { ...rowH },
        freezeRows: freeze.rows,
        freezeCols: freeze.cols,
        hiddenRows: [...hiddenRows].filter((r) => !filterHiddenRows.has(r)),
        hiddenCols: [...hiddenCols],
        totalRows,
        totalCols,
        zoom,
        manualRows: [...manualRows],
      }
      if (defaultRowH !== DEFAULT_ROW_H) snap.defaultRowH = defaultRowH
      if (defaultColW !== DEFAULT_COL_W) snap.defaultColW = defaultColW
      return snap
    },

    restore(snap, { keepFits = false, keepFilter = false } = {}) {
      if (!snap) return
      clearSizes(colW)
      clearSizes(rowH)
      if (!keepFits) clearSizes(fitRowH)
      Object.assign(colW, snap.colW || {})
      Object.assign(rowH, snap.rowH || {})
      replace(
        manualRows,
        Array.isArray(snap.manualRows) ? snap.manualRows : Object.keys(rowH).map(Number),
      )
      freeze.rows = snap.freezeRows || 0
      freeze.cols = snap.freezeCols || 0
      replace(hiddenRows, snap.hiddenRows || [])
      if (keepFilter) {
        for (const r of hiddenRows) filterHiddenRows.delete(r)
        for (const r of filterHiddenRows) hiddenRows.add(r)
      } else filterHiddenRows.clear()
      replace(hiddenCols, snap.hiddenCols || [])
      totalRows = clampTotal(
        typeof snap.totalRows === 'number' ? snap.totalRows : DEFAULT_TOTAL_ROWS,
      )
      totalCols = clampTotal(
        typeof snap.totalCols === 'number' ? snap.totalCols : DEFAULT_TOTAL_COLS,
      )
      if (typeof snap.zoom === 'number') zoom = clampZoom(snap.zoom)
      defaultRowH = sheetDefault(snap.defaultRowH, DEFAULT_ROW_H, MIN_ROW_H)
      defaultColW = sheetDefault(snap.defaultColW, DEFAULT_COL_W, MIN_COL_W)
      sizesRevision++
    },
  }
}
