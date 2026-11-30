import type { Cell } from '../selection.js'

export interface CanvasRect {
  left: number
  top: number
}

export interface HitGeometry {
  hitTest(ex: number, ey: number, rect: CanvasRect): Cell | null
  hitTestCorner(ex: number, ey: number, rect: CanvasRect): boolean
  hitTestColResize(ex: number, ey: number, rect: CanvasRect): number | null
  hitTestRowResize(ex: number, ey: number, rect: CanvasRect): number | null
  hitTestColHeader(ex: number, ey: number, rect: CanvasRect): number | null
  hitTestRowHeader(ex: number, ey: number, rect: CanvasRect): number | null
  colX(c: number): number
  rowY(r: number): number
  cw(c: number): number
  rh(r: number): number
}

export type Hit =
  | { kind: 'colResize'; col: number }
  | { kind: 'rowResize'; row: number }
  | { kind: 'fillHandle' }
  | { kind: 'corner' }
  | { kind: 'colHeader'; col: number }
  | { kind: 'rowHeader'; row: number }
  | { kind: 'cell'; r: number; c: number }
  | { kind: 'none' }

export interface HitOptions {
  resize?: boolean
  fill?: boolean
}

export interface HitTesterOptions {
  geo: HitGeometry
  getZoom(): number
  fillCorner(): Cell | null
}

export interface HitTester {
  at(ex: number, ey: number, rect: CanvasRect, opts?: HitOptions): Hit
  onFillHandle(ex: number, ey: number, rect: CanvasRect): boolean
}

export const FILL_HANDLE_RADIUS = 6

export function createHitTester({ geo, getZoom, fillCorner }: HitTesterOptions): HitTester {
  function onFillHandle(ex: number, ey: number, rect: CanvasRect): boolean {
    const corner = fillCorner()
    if (!corner) return false
    const zoom = getZoom()
    const x = (ex - rect.left) / zoom
    const y = (ey - rect.top) / zoom
    const fx = geo.colX(corner.c) + geo.cw(corner.c)
    const fy = geo.rowY(corner.r) + geo.rh(corner.r)
    return Math.hypot(x - fx, y - fy) <= FILL_HANDLE_RADIUS
  }

  function at(
    ex: number,
    ey: number,
    rect: CanvasRect,
    { resize = true, fill = true }: HitOptions = {},
  ): Hit {
    if (resize) {
      const col = geo.hitTestColResize(ex, ey, rect)
      if (col !== null) return { kind: 'colResize', col }
      const row = geo.hitTestRowResize(ex, ey, rect)
      if (row !== null) return { kind: 'rowResize', row }
    }
    if (fill && onFillHandle(ex, ey, rect)) return { kind: 'fillHandle' }
    if (geo.hitTestCorner(ex, ey, rect)) return { kind: 'corner' }
    const col = geo.hitTestColHeader(ex, ey, rect)
    if (col !== null) return { kind: 'colHeader', col }
    const row = geo.hitTestRowHeader(ex, ey, rect)
    if (row !== null) return { kind: 'rowHeader', row }
    const cell = geo.hitTest(ex, ey, rect)
    return cell ? { kind: 'cell', r: cell.r, c: cell.c } : { kind: 'none' }
  }

  return { at, onFillHandle }
}
