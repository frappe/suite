import { cellId, colLabel } from '../../utils/cells.js'
import { checkboxRect } from '../checkbox-geometry.js'
import { COL_HEADER_H, ROW_HEADER_W } from '../constants.js'
import type { Cell, Selection, SelRange } from '../selection.js'
import type { CellBlock, DropdownPos, GridHost, ValidationRule } from '../types.js'
import { createDrags, resizeTargets, type ColDrag, type RowDrag } from './drag.js'
import type { Editor } from './editor.js'
import { createFillHandle } from './fill-handle.js'
import type { CanvasRect, HitGeometry, HitTester } from './hit-test.js'
import type { RangePicker } from './range-picker.js'
import { createWheelSort, ROWS_PER_NOTCH } from './wheel-step.js'

export interface MouseGeometry extends Pick<
  HitGeometry,
  | 'hitTest'
  | 'hitTestColResize'
  | 'hitTestRowResize'
  | 'hitTestColHeader'
  | 'hitTestRowHeader'
  | 'colX'
  | 'rowY'
  | 'cw'
  | 'rh'
> {
  colInsertIndex(ex: number, rect: CanvasRect): number
  rowInsertIndex(ey: number, rect: CanvasRect): number
}

export type MouseHost = Pick<
  GridHost,
  | 'onSelect'
  | 'onHyperlinkClick'
  | 'onCheckboxToggle'
  | 'onDropdownClick'
  | 'onFill'
  | 'onPivotDrill'
  | 'onLinkHover'
  | 'onColMove'
  | 'onRowMove'
  | 'onResizeEnd'
  | 'canResize'
>

export interface MouseOptions {
  canvas: HTMLCanvasElement
  geo: MouseGeometry
  hits: HitTester
  picker: Pick<
    RangePicker,
    'target' | 'pickColumn' | 'pickRow' | 'pickCell' | 'isDragging' | 'dragTo' | 'endDrag'
  >
  editor: Pick<Editor, 'isOpen' | 'commit' | 'open'>
  sel: Selection
  host: MouseHost
  getZoom(): number
  totalRows(): number
  totalCols(): number
  canEdit(): boolean
  moveSel(r: number, c: number): void
  extendSel(r: number, c: number): void
  resetTabAnchor(): void
  resolveMaster(r: number, c: number): Cell
  crossSheetName(): string | null
  editValue(r: number, c: number): string
  hyperlinkAt(r: number, c: number): string | undefined
  validationAt(r: number, c: number): ValidationRule | null | undefined
  hasValue(r: number, c: number): boolean
  colWidth(c: number): number
  rowHeight(r: number): number
  setColWidths(cols: readonly number[], w: number): void
  setRowHeights(rows: readonly number[], h: number): void
  onResizeEnd?(): void
  autoFitCol(c: number): Promise<void>
  autoFitRow(r: number): Promise<void>
  scrollBy(dx: number, dy: number): void
  wheelStep(cols: number, rows: number): void
  reveal(r: number, c: number): void
  render(): void
}

export interface Mouse {
  colDrag(): ColDrag | null
  rowDrag(): RowDrag | null
  fillTarget(): CellBlock | null
  selecting(): boolean
  preMousedownSel(): SelRange | null
  destroy(): void
}

const LIST_CLICK_SLOP = 4
const EDGE_ZONE = 16
const EDGE_STEP_MS = 50

export function createMouse(o: MouseOptions): Mouse {
  const { canvas, geo, hits, picker, editor, sel: S, host } = o
  const canResize = () => o.canEdit() && host.canResize?.() !== false

  let dragging = false
  let pressed: Cell | null = null
  let moved = false
  let headerDrag: 'col' | 'row' | null = null
  let edgeDir = 0
  let edgeTimer: ReturnType<typeof setInterval> | null = null
  let preSel: SelRange | null = null
  const sortWheel = createWheelSort()
  let headersOfCells: { cells: SelRange; made: SelRange } | null = null
  const sameRange = (a: SelRange, b: SelRange) =>
    a.mode === b.mode && a.r0 === b.r0 && a.r1 === b.r1 && a.c0 === b.c0 && a.c1 === b.c1
  function cellsBehind(mode: 'row' | 'col'): SelRange | null {
    const was = headersOfCells
    return was && was.made.mode === mode && sameRange(was.made, S.range()) ? was.cells : null
  }
  let pendingListOpen: {
    id: string
    rule: ValidationRule
    r: number
    c: number
    downX: number
    downY: number
    pos: DropdownPos
  } | null = null
  let lastLinkHover: string | null = null

  const rectOf = (): CanvasRect => canvas.getBoundingClientRect()
  const drags = createDrags({
    canvasRect: rectOf,
    colInsertIndex: (ex, rect) => geo.colInsertIndex(ex, rect),
    rowInsertIndex: (ey, rect) => geo.rowInsertIndex(ey, rect),
    getZoom: o.getZoom,
    setColWidths: o.setColWidths,
    setRowHeights: o.setRowHeights,
    onColMove: (from, to, count) => host.onColMove?.(from, to, count),
    onRowMove: (from, to, count) => host.onRowMove?.(from, to, count),
    onResizeEnd: () => {
      o.onResizeEnd?.()
      host.onResizeEnd?.()
    },
    render: o.render,
  })
  const fill = createFillHandle({
    range: () => S.range(),
    anchor: () => S.anchor,
    setAnchor: (r, c) => {
      S.anchor = { r, c }
    },
    extendSel: o.extendSel,
    reveal: o.reveal,
    render: o.render,
    hasValue: o.hasValue,
    totalRows: o.totalRows,
    totalCols: o.totalCols,
    onFill: host.onFill,
  })

  function selectWhole(mode: 'all' | 'row', anchor: Cell, head: Cell, label: string): void {
    editor.commit()
    S.mode = mode
    S.anchor = anchor
    S.head = head
    canvas.focus()
    o.render()
    host.onSelect?.(label)
  }

  function pressHeader(mode: 'col' | 'row', i: number): void {
    dragging = true
    moved = false
    headerDrag = mode
    pressed = mode === 'col' ? { r: 0, c: i } : { r: i, c: 0 }
  }

  function headTo(i: number): void {
    if (headerDrag === 'col') {
      const c = Math.max(0, Math.min(i, o.totalCols() - 1))
      if (c !== pressed?.c) moved = true
      if (c === S.head.c) return
      S.extendTo(o.totalRows() - 1, c)
      o.reveal(-1, c)
      o.render()
      const { c0, c1 } = S.range()
      host.onSelect?.(colLabel(c0) + ':' + colLabel(c1))
      return
    }
    const r = Math.max(0, Math.min(i, o.totalRows() - 1))
    if (r !== pressed?.r) moved = true
    if (r === S.head.r) return
    S.extendTo(r, o.totalCols() - 1)
    o.reveal(r, -1)
    o.render()
    const { r0, r1 } = S.range()
    host.onSelect?.(`${r0 + 1}:${r1 + 1}`)
  }

  function stepEdge(): void {
    headTo((headerDrag === 'col' ? S.head.c : S.head.r) + edgeDir)
  }

  function setEdge(dir: number): void {
    if (dir === edgeDir) return
    edgeDir = dir
    if (edgeTimer) clearInterval(edgeTimer)
    edgeTimer = null
    if (!dir) return
    stepEdge()
    edgeTimer = setInterval(stepEdge, EDGE_STEP_MS)
  }

  function edgeOf(e: MouseEvent, rect: DOMRect): number {
    const z = o.getZoom()
    if (headerDrag === 'col') {
      if (e.clientX >= rect.right - EDGE_ZONE) return 1
      return e.clientX < rect.left + ROW_HEADER_W * z ? -1 : 0
    }
    if (e.clientY >= rect.bottom - EDGE_ZONE) return 1
    return e.clientY < rect.top + COL_HEADER_H * z ? -1 : 0
  }

  function dragHeader(e: MouseEvent): void {
    if (!headerDrag) return
    const rect = canvas.getBoundingClientRect()
    const dir = edgeOf(e, rect)
    setEdge(dir)
    if (dir) return
    const i =
      headerDrag === 'col'
        ? (geo.hitTestColHeader(e.clientX, e.clientY, rect) ??
          geo.hitTest(e.clientX, e.clientY, rect)?.c)
        : (geo.hitTestRowHeader(e.clientX, e.clientY, rect) ??
          geo.hitTest(e.clientX, e.clientY, rect)?.r)
    if (i != null) headTo(i)
  }

  function onMouseDown(e: MouseEvent): void {
    const rect = rectOf()
    preSel = S.range()
    if (e.button !== 2) headersOfCells = null

    if (e.button === 2) {
      const h = geo.hitTest(e.clientX, e.clientY, rect)
      if (h && h.r >= preSel.r0 && h.r <= preSel.r1 && h.c >= preSel.c0 && h.c <= preSel.c1) {
        canvas.focus()
        return
      }
    }

    const pickInput = picker.target()
    if (pickInput) {
      e.preventDefault()
      const hit = hits.at(e.clientX, e.clientY, rect)
      if (hit.kind === 'colHeader') {
        picker.pickColumn(pickInput, hit.col)
        return
      }
      if (hit.kind === 'rowHeader') {
        picker.pickRow(pickInput, hit.row)
        return
      }
      if (hit.kind !== 'cell') return
      const a = S.anchor
      if (editor.isOpen() && hit.r === a.r && hit.c === a.c && !o.crossSheetName()) return
      const m = o.resolveMaster(hit.r, hit.c)
      picker.pickCell(pickInput, m.r, m.c, e.shiftKey)
      return
    }

    const hit = hits.at(e.clientX, e.clientY, rect, { resize: canResize(), fill: o.canEdit() })
    const range = S.range()

    switch (hit.kind) {
      case 'colResize': {
        e.preventDefault()
        const inBlock = S.mode === 'col' && hit.col >= range.c0 && hit.col <= range.c1
        const cols = resizeTargets(
          hit.col,
          inBlock,
          S.mode === 'all',
          range.c0,
          range.c1,
          o.totalCols(),
        )
        drags.startColResize(cols, e.clientX, o.colWidth(hit.col))
        return
      }
      case 'rowResize': {
        e.preventDefault()
        const inBlock = S.mode === 'row' && hit.row >= range.r0 && hit.row <= range.r1
        const rows = resizeTargets(
          hit.row,
          inBlock,
          S.mode === 'all',
          range.r0,
          range.r1,
          o.totalRows(),
        )
        drags.startRowResize(rows, e.clientY, o.rowHeight(hit.row))
        return
      }
      case 'fillHandle':
        fill.start(e.clientX, e.clientY)
        return
      case 'corner':
        selectWhole('all', { r: 0, c: 0 }, { r: o.totalRows() - 1, c: o.totalCols() - 1 }, 'A1')
        return
      case 'colHeader': {
        if (e.button === 2 && S.mode === 'all') {
          canvas.focus()
          return
        }
        editor.commit()
        const col = hit.col
        const was = S.range()
        const wasSelected = S.mode === 'col' && col >= was.c0 && col <= was.c1
        if (e.shiftKey) {
          S.mode = 'col'
          S.head = { r: o.totalRows() - 1, c: col }
          const c0 = Math.min(S.anchor.c, col)
          const c1 = Math.max(S.anchor.c, col)
          host.onSelect?.(colLabel(c0) + ':' + colLabel(c1))
        }
        const range = S.range()
        const inBlock =
          S.mode === 'col' && range.c1 > range.c0 && col >= range.c0 && col <= range.c1
        if (!inBlock && !e.shiftKey) {
          const behind = e.button === 2 ? cellsBehind('row') : null
          const cells = e.button === 2 && S.mode === 'cell' ? range : behind
          const ofCells = !!cells && col >= cells.c0 && col <= cells.c1
          const [c0, c1] = cells && ofCells ? [cells.c0, cells.c1] : [col, col]
          S.mode = 'col'
          S.anchor = { r: 0, c: c0 }
          S.head = { r: o.totalRows() - 1, c: c1 }
          headersOfCells = cells && ofCells ? { cells, made: S.range() } : null
          host.onSelect?.(colLabel(c0) + ':' + colLabel(c1))
        }
        const movable = e.button === 0 && o.canEdit() && !!host.onColMove
        if (movable && wasSelected && !e.shiftKey) {
          if (inBlock) drags.armColMove(range.c0, range.c1 - range.c0 + 1, e.clientX, e.clientY)
          else drags.armColMove(col, 1, e.clientX, e.clientY)
        } else if (e.button === 0) pressHeader('col', col)
        canvas.focus()
        o.render()
        return
      }
      case 'rowHeader': {
        const row = hit.row
        const inRows = S.mode === 'row' && row >= range.r0 && row <= range.r1
        if (e.button === 2 && (inRows || S.mode === 'all')) {
          canvas.focus()
          return
        }
        if (e.shiftKey) {
          const r0 = Math.min(S.anchor.r, row)
          const r1 = Math.max(S.anchor.r, row)
          selectWhole('row', S.anchor, { r: row, c: o.totalCols() - 1 }, `${r0 + 1}:${r1 + 1}`)
          if (e.button === 0) pressHeader('row', row)
          return
        }
        const movable = e.button === 0 && o.canEdit() && !!host.onRowMove
        if (movable && inRows) {
          editor.commit()
          const only = () =>
            selectWhole(
              'row',
              { r: row, c: 0 },
              { r: row, c: o.totalCols() - 1 },
              `${row + 1}:${row + 1}`,
            )
          drags.armRowMove(range.r0, range.r1 - range.r0 + 1, e.clientX, e.clientY, only)
          canvas.focus()
          return
        }
        const behind = e.button === 2 ? cellsBehind('col') : null
        const cells = e.button === 2 && S.mode === 'cell' ? range : behind
        const ofCells = !!cells && row >= cells.r0 && row <= cells.r1
        const [r0, r1] = cells && ofCells ? [cells.r0, cells.r1] : [row, row]
        selectWhole('row', { r: r0, c: 0 }, { r: r1, c: o.totalCols() - 1 }, `${r0 + 1}:${r1 + 1}`)
        headersOfCells = cells && ofCells ? { cells, made: S.range() } : null
        if (e.button === 0) pressHeader('row', row)
        return
      }
      case 'none':
        editor.commit()
        return
      case 'cell':
        editor.commit()
        pressCell(e, rect, hit.r, hit.c)
    }
  }

  function pressCell(e: MouseEvent, rect: CanvasRect, r: number, c: number): void {
    canvas.focus()
    const id = cellId(r, c)

    const url = o.hyperlinkAt(r, c)
    if ((e.ctrlKey || e.metaKey) && url) {
      host.onHyperlinkClick?.(url)
      return
    }

    const rule = o.validationAt(r, c)
    const z = o.getZoom()

    if (rule?.type === 'checkbox' && o.canEdit()) {
      const box = checkboxRect(geo.cw(c), geo.rh(r))
      const lx = (e.clientX - rect.left) / z - geo.colX(c)
      const ly = (e.clientY - rect.top) / z - geo.rowY(r)
      if (lx >= box.x && lx <= box.x + box.size && ly >= box.y && ly <= box.y + box.size) {
        e.stopPropagation()
        o.moveSel(r, c)
        host.onCheckboxToggle?.(id)
        return
      }
    }

    if (
      rule?.type === 'list' &&
      o.canEdit() &&
      e.detail === 1 &&
      !e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey
    ) {
      pendingListOpen = {
        id,
        rule,
        r,
        c,
        downX: e.clientX,
        downY: e.clientY,
        pos: {
          x: rect.left + geo.colX(c) * z,
          y: rect.top + (geo.rowY(r) + geo.rh(r)) * z,
          w: geo.cw(c) * z,
        },
      }
    }

    dragging = true
    const m = o.resolveMaster(r, c)
    pressed = m
    moved = false
    if (e.shiftKey) o.extendSel(m.r, m.c)
    else {
      o.resetTabAnchor()
      o.moveSel(m.r, m.c)
    }
  }

  function onDblClick(e: MouseEvent): void {
    if (!o.canEdit()) return
    const hit = hits.at(e.clientX, e.clientY, rectOf())
    switch (hit.kind) {
      case 'fillHandle':
        fill.fillDown(e.metaKey || e.ctrlKey)
        return
      case 'colResize':
      case 'colHeader':
        if (!canResize()) return
        void o.autoFitCol(hit.col).then(() => host.onResizeEnd?.())
        return
      case 'rowResize':
      case 'rowHeader':
        if (!canResize()) return
        void o.autoFitRow(hit.row).then(() => host.onResizeEnd?.())
        return
      case 'cell':
        if (host.onPivotDrill?.(hit.r, hit.c)) return
        editor.open(o.editValue(hit.r, hit.c), 'edit')
        return
      default:
        return
    }
  }

  function cursorFor(
    e: MouseEvent,
    rect: CanvasRect,
    overFill: boolean,
    overLink: string | undefined,
  ): string {
    const resizeCol = geo.hitTestColResize(e.clientX, e.clientY, rect)
    const resizing = drags.resizing()
    const resizeRow = resizing === 'col' ? null : geo.hitTestRowResize(e.clientX, e.clientY, rect)
    const range = S.range()
    const headerCol = geo.hitTestColHeader(e.clientX, e.clientY, rect)
    const headerRow = geo.hitTestRowHeader(e.clientX, e.clientY, rect)
    const overColHeader =
      resizeCol === null &&
      !resizing &&
      o.canEdit() &&
      !!host.onColMove &&
      S.mode === 'col' &&
      headerCol !== null &&
      headerCol >= range.c0 &&
      headerCol <= range.c1
    const overRowHeader =
      resizeRow === null &&
      !resizing &&
      o.canEdit() &&
      !!host.onRowMove &&
      S.mode === 'row' &&
      headerRow !== null &&
      headerRow >= range.r0 &&
      headerRow <= range.r1
    if (drags.colDrag()?.moved || drags.rowDrag()?.moved) return 'grabbing'
    if (resizeCol !== null || resizing === 'col') return 'col-resize'
    if (resizeRow !== null || resizing === 'row') return 'row-resize'
    if (overFill) return 'crosshair'
    if (overColHeader || overRowHeader) return 'grab'
    if (overLink) return 'pointer'
    return 'default'
  }

  function onMouseMove(e: MouseEvent): void {
    const rect = rectOf()
    const busy = drags.resizing() !== null || dragging
    const overFill = !busy && o.canEdit() && hits.onFillHandle(e.clientX, e.clientY, rect)
    const hover = !busy && !overFill ? geo.hitTest(e.clientX, e.clientY, rect) : null
    const overLink = hover ? o.hyperlinkAt(hover.r, hover.c) : undefined
    canvas.style.cursor = cursorFor(e, rect, overFill, overLink)

    const linkKey = hover && overLink ? `${hover.r},${hover.c}` : null
    if (linkKey !== lastLinkHover) {
      lastLinkHover = linkKey
      host.onLinkHover?.(
        hover && overLink
          ? { r: hover.r, c: hover.c, id: cellId(hover.r, hover.c), url: overLink }
          : null,
      )
    }

    if (fill.active()) {
      fill.move(e.clientX, e.clientY, geo.hitTest(e.clientX, e.clientY, rect))
      return
    }
    if (picker.isDragging()) {
      const h = geo.hitTest(e.clientX, e.clientY, rect)
      if (h) picker.dragTo(h.r, h.c)
      return
    }
    if (!dragging || headerDrag) return
    const h = geo.hitTest(e.clientX, e.clientY, rect)
    if (!h) return
    const m = o.resolveMaster(h.r, h.c)
    if (!pressed || m.r !== pressed.r || m.c !== pressed.c) moved = true
    o.extendSel(h.r, h.c)
  }

  function onMouseUp(e: MouseEvent): void {
    fill.end(e.metaKey || e.ctrlKey)
    picker.endDrag()
    if (pendingListOpen) {
      const p = pendingListOpen
      pendingListOpen = null
      if (Math.hypot(e.clientX - p.downX, e.clientY - p.downY) <= LIST_CLICK_SLOP) {
        const h = geo.hitTest(e.clientX, e.clientY, rectOf())
        if (h && h.r === p.r && h.c === p.c) host.onDropdownClick?.(p.id, p.rule, p.pos)
      }
    }
    endSelecting()
  }

  function onDocMouseUp(e: MouseEvent): void {
    fill.end(e.metaKey || e.ctrlKey)
    endSelecting()
  }

  function endSelecting(): void {
    if (!dragging) return
    dragging = false
    headerDrag = null
    setEdge(0)
    const wasMoved = moved
    moved = false
    pressed = null
    if (wasMoved) o.render()
  }

  function onMouseLeave(): void {
    if (lastLinkHover === null) return
    lastLinkHover = null
    host.onLinkHover?.(null)
  }

  function onWheel(e: WheelEvent): void {
    if (e.ctrlKey) return
    e.preventDefault()
    if (sortWheel(e) === 'free' || e.metaKey) {
      const z = o.getZoom()
      o.scrollBy(e.deltaX / z, e.deltaY / z)
      return
    }
    let dx = e.deltaX
    let dy = e.deltaY
    if (e.shiftKey && !dx) [dx, dy] = [dy, 0]
    o.wheelStep(Math.sign(dx) * ROWS_PER_NOTCH, Math.sign(dy) * ROWS_PER_NOTCH)
  }

  canvas.addEventListener('mousedown', onMouseDown)
  canvas.addEventListener('dblclick', onDblClick)
  canvas.addEventListener('mouseleave', onMouseLeave)
  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('mouseup', onMouseUp)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  document.addEventListener('mouseup', onDocMouseUp, true)
  document.addEventListener('mousemove', dragHeader)

  return {
    colDrag: () => drags.colDrag(),
    rowDrag: () => drags.rowDrag(),
    fillTarget: () => fill.target(),
    selecting: () => dragging && moved,
    preMousedownSel: () => preSel,
    destroy: () => {
      setEdge(0)
      document.removeEventListener('mouseup', onDocMouseUp, true)
      document.removeEventListener('mousemove', dragHeader)
      drags.destroy()
    },
  }
}
