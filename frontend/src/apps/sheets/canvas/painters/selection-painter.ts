import { cellId } from '../../utils/cells.js'
import {
  ACTIVE_W,
  COL_HEADER_H,
  COLORS,
  FRAME_W,
  GRID_LINE,
  OUTLINE_W,
  ROW_HEADER_W,
  SEL_ALPHA,
} from '../constants.js'
import type { Geometry } from '../geometry.js'
import type { Cell } from '../selection.js'
import type { CellBlock, CellProvider } from '../types.js'

const HANDLE = 7
const HANDLE_RING = 1

export interface SelectionPainter {
  drawSelFill(range: CellBlock, sel: Cell | null, getMergeInfo: CellProvider['getMergeInfo']): void
  drawRangeOutline(
    range: CellBlock,
    sel: Cell | null,
    getMergeInfo: CellProvider['getMergeInfo'],
  ): void
  drawSelectionBorder(
    sel: Cell,
    range: CellBlock,
    fc: number,
    fr: number,
    mainX: number,
    mainY: number,
    cssW: number,
    cssH: number,
    getMergeInfo: CellProvider['getMergeInfo'],
    handle?: boolean,
  ): void
  drawMarchingAnts(rect: CellBlock, phase: number): void
  drawFillPreview(rect: CellBlock): void
  drawPickerFill(rect: CellBlock): void
  drawPickerBorder(rect: CellBlock): void
  drawFilterOutline(rect: CellBlock): void
}

export function createSelectionPainter(
  ctx: CanvasRenderingContext2D,
  { cw, rh, colX, rowY }: Pick<Geometry, 'cw' | 'rh' | 'colX' | 'rowY'>,
): SelectionPainter {
  function drawSelFill(
    { r0, c0, r1, c1 }: CellBlock,
    sel: Cell | null,
    getMergeInfo: CellProvider['getMergeInfo'],
  ): void {
    const x = colX(c0),
      y = rowY(r0)
    const w = colX(c1) + cw(c1) - x
    const h = rowY(r1) + rh(r1) - y
    if (sel) {
      const { w: aw, h: ah } = _activeSize(sel, getMergeInfo)
      if (w <= aw && h <= ah) return
    }
    ctx.save()
    ctx.globalAlpha = SEL_ALPHA
    ctx.fillStyle = COLORS.selFill
    ctx.fillRect(x, y, w, h)
    ctx.restore()
  }

  function drawRangeOutline(
    range: CellBlock,
    sel: Cell | null,
    getMergeInfo: CellProvider['getMergeInfo'],
  ): void {
    const x = colX(range.c0),
      y = rowY(range.r0)
    const w = colX(range.c1) + cw(range.c1) - x
    const h = rowY(range.r1) + rh(range.r1) - y
    if (sel) {
      const { w: aw, h: ah } = _activeSize(sel, getMergeInfo)
      if (w <= aw && h <= ah) return
    }
    ctx.save()
    ctx.strokeStyle = COLORS.selBorder
    ctx.lineWidth = OUTLINE_W
    ctx.strokeRect(x + GRID_LINE, y + GRID_LINE, w, h)
    ctx.restore()
  }

  function _activeSize(sel: Cell, getMergeInfo: CellProvider['getMergeInfo']) {
    const merge = getMergeInfo ? getMergeInfo(cellId(sel.r, sel.c)) : null
    const spanC = merge ? merge.colSpan : 1
    const spanR = merge ? merge.rowSpan : 1
    let w = 0,
      h = 0
    for (let i = 0; i < spanC; i++) w += cw(sel.c + i)
    for (let i = 0; i < spanR; i++) h += rh(sel.r + i)
    return { w, h, spanC, spanR }
  }

  function drawSelectionBorder(
    sel: Cell,
    range: CellBlock,
    fc: number,
    fr: number,
    mainX: number,
    mainY: number,
    cssW: number,
    cssH: number,
    getMergeInfo: CellProvider['getMergeInfo'],
    handle = true,
  ): void {
    const { w: mergedW, h: mergedH, spanC, spanR } = _activeSize(sel, getMergeInfo)

    const x = colX(sel.c),
      y = rowY(sel.r)
    const clipX = sel.c < fc ? ROW_HEADER_W : mainX
    const clipY = sel.r < fr ? COL_HEADER_H : mainY
    ctx.save()
    ctx.beginPath()
    ctx.rect(clipX, clipY, Math.max(0, cssW - clipX), Math.max(0, cssH - clipY))
    ctx.clip()
    const sr1 = Math.max(range.r1, sel.r + spanR - 1),
      sc1 = Math.max(range.c1, sel.c + spanC - 1)
    const right = colX(sc1) + cw(sc1),
      bottom = rowY(sr1) + rh(sr1)
    ctx.strokeStyle = COLORS.selBorder
    ctx.lineWidth = ACTIVE_W
    _strokeInside(x, y, mergedW, mergedH)
    ctx.lineWidth = 1
    if (handle) _drawFillHandle(right, bottom)
    ctx.restore()
  }

  function _strokeInside(x: number, y: number, w: number, h: number): void {
    const inset = GRID_LINE - OUTLINE_W / 2 + ACTIVE_W / 2
    ctx.strokeRect(x + inset, y + inset, w + OUTLINE_W - ACTIVE_W, h + OUTLINE_W - ACTIVE_W)
  }

  function _drawFillHandle(hx: number, hy: number): void {
    const x = hx + GRID_LINE - HANDLE / 2,
      y = hy + GRID_LINE - HANDLE / 2
    ctx.fillStyle = COLORS.white
    ctx.fillRect(
      x - HANDLE_RING,
      y - HANDLE_RING,
      HANDLE + 2 * HANDLE_RING,
      HANDLE + 2 * HANDLE_RING,
    )
    ctx.fillStyle = COLORS.selHandle
    ctx.fillRect(x, y, HANDLE, HANDLE)
  }

  function drawMarchingAnts({ r0, c0, r1, c1 }: CellBlock, phase: number): void {
    const x = colX(c0),
      y = rowY(r0)
    const w = colX(c1) + cw(c1) - x
    const h = rowY(r1) + rh(r1) - y
    ctx.save()
    ctx.lineWidth = ACTIVE_W
    ctx.strokeStyle = COLORS.selBorder
    ctx.setLineDash([4, 4])
    ctx.lineDashOffset = -phase
    _strokeInside(x, y, w, h)
    ctx.restore()
  }

  function drawFillPreview({ r0, c0, r1, c1 }: CellBlock): void {
    const x = colX(c0),
      y = rowY(r0)
    const w = colX(c1) + cw(c1) - x
    const h = rowY(r1) + rh(r1) - y
    ctx.save()
    ctx.lineWidth = ACTIVE_W
    ctx.strokeStyle = COLORS.fillPreview
    ctx.setLineDash([4, 3])
    _strokeInside(x, y, w, h)
    ctx.restore()
  }

  function drawPickerFill({ r0, c0, r1, c1 }: CellBlock): void {
    const x = colX(c0),
      y = rowY(r0)
    const w = colX(c1) + cw(c1) - x
    const h = rowY(r1) + rh(r1) - y
    ctx.fillStyle = COLORS.pickerFill
    ctx.fillRect(x, y, w, h)
  }

  function drawPickerBorder({ r0, c0, r1, c1 }: CellBlock): void {
    const x = colX(c0),
      y = rowY(r0)
    const w = colX(c1) + cw(c1) - x
    const h = rowY(r1) + rh(r1) - y
    ctx.save()
    ctx.strokeStyle = COLORS.pickerBorder
    ctx.lineWidth = FRAME_W
    ctx.setLineDash([6, 4])
    ctx.strokeRect(x + GRID_LINE, y + GRID_LINE, w, h)
    ctx.restore()
  }

  function drawFilterOutline({ r0, c0, r1, c1 }: CellBlock): void {
    const x = colX(c0),
      y = rowY(r0)
    const w = colX(c1) + cw(c1) - x
    const h = rowY(r1) + rh(r1) - y
    ctx.save()
    ctx.strokeStyle = COLORS.filterOutline
    ctx.lineWidth = OUTLINE_W
    ctx.strokeRect(x + GRID_LINE, y + GRID_LINE, w, h)
    ctx.restore()
  }

  return {
    drawSelFill,
    drawRangeOutline,
    drawSelectionBorder,
    drawMarchingAnts,
    drawFillPreview,
    drawPickerFill,
    drawPickerBorder,
    drawFilterOutline,
  }
}
