import type { CanvasRect } from './hit-test.js'

export interface ColDrag {
  fromCol: number
  count: number
  startX: number
  startY: number
  moved: boolean
  insertCol: number | null
}

export interface RowDrag {
  fromRow: number
  count: number
  startX: number
  startY: number
  moved: boolean
  insertRow: number | null
}

export interface DragOptions {
  canvasRect(): CanvasRect
  colInsertIndex(ex: number, rect: CanvasRect): number
  rowInsertIndex(ey: number, rect: CanvasRect): number
  getZoom(): number
  setColWidths(cols: readonly number[], w: number): void
  setRowHeights(rows: readonly number[], h: number): void
  onColMove?(fromCol: number, toCol: number, count: number): void
  onRowMove?(fromRow: number, toRow: number, count: number): void
  onResizeEnd?(): void
  render(): void
}

export interface Drags {
  startColResize(cols: number[], startX: number, startW: number): void
  startRowResize(rows: number[], startY: number, startH: number): void
  armColMove(fromCol: number, count: number, startX: number, startY: number): void
  armRowMove(
    fromRow: number,
    count: number,
    startX: number,
    startY: number,
    onStill?: () => void,
  ): void
  resizing(): 'col' | 'row' | null
  colDrag(): ColDrag | null
  rowDrag(): RowDrag | null
  destroy(): void
}

export function resizeSpan(
  i: number,
  inBlock: boolean,
  all: boolean,
  lo: number,
  hi: number,
  total: number,
): [number, number] {
  if (all) return [0, total - 1]
  if (inBlock) return [lo, hi]
  return [i, i]
}

export function resizeTargets(...args: Parameters<typeof resizeSpan>): number[] {
  const [first, last] = resizeSpan(...args)
  return Array.from({ length: last - first + 1 }, (_, k) => first + k)
}

const MOVE_THRESHOLD = 5
const MIN_COL_W = 30
const MIN_ROW_H = 16

export function createDrags(o: DragOptions): Drags {
  let colResize: { cols: number[]; startX: number; startW: number } | null = null
  let rowResize: { rows: number[]; startY: number; startH: number } | null = null
  let colMove: ColDrag | null = null
  let rowMove: RowDrag | null = null
  let rowStill: (() => void) | undefined

  function pastThreshold(drag: ColDrag | RowDrag, e: MouseEvent): boolean {
    if (!drag.moved)
      drag.moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= MOVE_THRESHOLD
    return drag.moved
  }

  function onMove(e: MouseEvent): void {
    const z = o.getZoom()
    if (colMove && pastThreshold(colMove, e)) {
      colMove.insertCol = o.colInsertIndex(e.clientX, o.canvasRect())
      document.body.style.cursor = 'grabbing'
      o.render()
    }
    if (rowMove && pastThreshold(rowMove, e)) {
      rowMove.insertRow = o.rowInsertIndex(e.clientY, o.canvasRect())
      document.body.style.cursor = 'grabbing'
      o.render()
    }
    if (colResize) {
      o.setColWidths(
        colResize.cols,
        Math.max(MIN_COL_W, colResize.startW + (e.clientX - colResize.startX) / z),
      )
      o.render()
    }
    if (rowResize) {
      o.setRowHeights(
        rowResize.rows,
        Math.max(MIN_ROW_H, rowResize.startH + (e.clientY - rowResize.startY) / z),
      )
      o.render()
    }
  }

  function onUp(): void {
    if (colMove) {
      const cd = colMove
      colMove = null
      document.body.style.cursor = ''
      if (cd.moved && cd.insertCol !== null) o.onColMove?.(cd.fromCol, cd.insertCol, cd.count)
      o.render()
    }
    if (rowMove) {
      const rd = rowMove
      rowMove = null
      document.body.style.cursor = ''
      const still = rowStill
      rowStill = undefined
      if (rd.moved && rd.insertRow !== null) o.onRowMove?.(rd.fromRow, rd.insertRow, rd.count)
      else if (!rd.moved) still?.()
      o.render()
    }
    const didResize = !!colResize || !!rowResize
    colResize = null
    rowResize = null
    if (didResize) o.onResizeEnd?.()
  }

  document.addEventListener('mousemove', onMove)
  document.addEventListener('mouseup', onUp)

  return {
    startColResize(cols, startX, startW) {
      colResize = { cols, startX, startW }
    },
    startRowResize(rows, startY, startH) {
      rowResize = { rows, startY, startH }
    },
    armColMove(fromCol, count, startX, startY) {
      colMove = { fromCol, count, startX, startY, moved: false, insertCol: null }
    },
    armRowMove(fromRow, count, startX, startY, onStill) {
      rowMove = { fromRow, count, startX, startY, moved: false, insertRow: null }
      rowStill = onStill
    },
    resizing: () => (colResize ? 'col' : rowResize ? 'row' : null),
    colDrag: () => colMove,
    rowDrag: () => rowMove,
    destroy() {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    },
  }
}
