import type { ViewModel } from '../core/view-model.js'
import { cellId, parseCellId } from '../utils/cells.js'
import type { Geometry } from './geometry.js'
import { jumpEdge, type Cell, type Selection, type SelRange } from './selection.js'
import type { CellProvider, CellValue, GridHost } from './types.js'
import type { Viewport } from './viewport.js'

export interface GridActionsOptions {
  vm: ViewModel
  geo: Pick<Geometry, 'rh' | 'cw'>
  vp: Pick<Viewport, 'ensureVisible'>
  sel: Selection
  cells: CellProvider
  host: GridHost
  getValue(id: string): CellValue
  cellIds(): string[]
  render(): void
}

export interface GridActions {
  activeId(): string
  moveSel(r: number, c: number): void
  stepSel(r: number, c: number): void
  moveFrom(): Cell
  selectMaster(): void
  extendSel(r: number, c: number): void
  setSelRange(range?: Partial<SelRange>): void
  onMove(cb: () => void): void

  hasValue(r: number, c: number): boolean
  editValue(r: number, c: number): string
  crossSheetName(): string | null
  resolveMaster(r: number, c: number): Cell
  skipHiddenRow(r: number, d: number): number
  skipHiddenCol(c: number, d: number): number
  jumpEdge(r: number, c: number, dr: number, dc: number): Cell
  lastUsedCell(): Cell
  rangeEditable(r0: number, c0: number, r1: number, c1: number): boolean
}

export function createGridActions(o: GridActionsOptions): GridActions {
  const { vm, geo, vp, sel: S, cells, host } = o
  const moveListeners: (() => void)[] = []
  let entry: { anchor: Cell; cell: Cell } | null = null

  const activeId = (): string => cellId(S.anchor.r, S.anchor.c)
  const hasValue = (r: number, c: number): boolean => !!o.getValue(cellId(r, c))

  function resolveMaster(r: number, c: number): Cell {
    const mid = cells.getMasterId?.(cellId(r, c))
    const p = mid ? parseCellId(mid) : null
    return p ? { r: p.row, c: p.col } : { r, c }
  }

  function skipHiddenRow(r: number, d: number): number {
    while (r >= 0 && r < vm.totalRows && geo.rh(r) === 0) r += d
    return Math.max(0, Math.min(vm.totalRows - 1, r))
  }
  function skipHiddenCol(c: number, d: number): number {
    while (c >= 0 && c < vm.totalCols && geo.cw(c) === 0) c += d
    return Math.max(0, Math.min(vm.totalCols - 1, c))
  }

  function moveSel(r: number, c: number): void {
    const master = resolveMaster(r, c)
    S.moveTo(master.r, master.c)
    entry = master.r === r && master.c === c ? null : { anchor: S.anchor, cell: { r, c } }
    vp.ensureVisible(S.anchor.r, S.anchor.c)
    for (const cb of moveListeners) cb()
    o.render()
    host.onSelect?.(activeId())
  }

  const moveFrom = (): Cell => (entry?.anchor === S.anchor ? entry.cell : S.anchor)

  function stepSel(r: number, c: number): void {
    const { r: top, c: left } = S.anchor
    const span = cells.getMergeInfo?.(activeId())
    const master = resolveMaster(r, c)
    if (!span || master.r !== top || master.c !== left) {
      moveSel(r, c)
      return
    }
    const from = moveFrom()
    if (r > from.r) moveSel(skipHiddenRow(top + span.rowSpan, 1), c)
    else if (r < from.r) moveSel(skipHiddenRow(top - 1, -1), c)
    else if (c > from.c) moveSel(r, skipHiddenCol(left + span.colSpan, 1))
    else if (c < from.c) moveSel(r, skipHiddenCol(left - 1, -1))
  }

  return {
    activeId,
    hasValue,
    moveSel,
    moveFrom,
    stepSel,

    selectMaster() {
      const { r, c } = S.anchor
      if (cells.getMasterId?.(activeId())) moveSel(r, c)
    },

    extendSel(r, c) {
      S.extendTo(r, c)
      if (S.mode === 'col') vp.ensureVisible(-1, S.head.c)
      else if (S.mode === 'row') vp.ensureVisible(S.head.r, -1)
      else vp.ensureVisible(S.head.r, S.head.c)
      o.render()
      host.onSelect?.(activeId())
    },

    setSelRange(range = {}) {
      const { r0, c0, r1, c1, mode } = range
      if (r0 == null || c0 == null || r1 == null || c1 == null) return
      S.set({ r0, c0, r1, c1, mode: mode || 'cell' })
      o.render()
      host.onSelect?.(activeId())
    },

    onMove: (cb) => {
      moveListeners.push(cb)
    },

    editValue(r, c) {
      const master = resolveMaster(r, c)
      const id = cellId(master.r, master.c)
      const v = cells.getEditValue ? cells.getEditValue(id) : o.getValue(id)
      return v == null ? '' : String(v)
    },

    crossSheetName() {
      const cur = host.getCurrentSheet?.()
      const home = host.getEditingHomeSheet?.()
      return home && cur && cur !== home ? cur : null
    },

    resolveMaster,
    skipHiddenRow,
    skipHiddenCol,

    jumpEdge(r, c, dr, dc) {
      const filled = new Set(o.cellIds())
      const isFilled = (row: number, col: number) => filled.has(cellId(row, col))
      return jumpEdge({ r, c }, dr, dc, isFilled, vm.totalRows - 1, vm.totalCols - 1)
    },

    lastUsedCell() {
      let r = 0,
        c = 0
      for (const id of o.cellIds()) {
        const p = parseCellId(id)
        if (p) {
          r = Math.max(r, p.row)
          c = Math.max(c, p.col)
        }
      }
      return { r, c }
    },

    rangeEditable(r0, c0, r1, c1) {
      if (!cells.isCellEditable) return true
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) if (!cells.isCellEditable(r, c)) return false
      return true
    },
  }
}
