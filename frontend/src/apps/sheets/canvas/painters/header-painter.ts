import { colLabel } from '../../utils/cells.js'
import {
  COL_HEADER_H,
  COLORS,
  FONT_FAMILY,
  HEADER_ACCENT_W,
  HEADER_FONT_SIZE,
  HEADER_WEIGHT,
  MARKED_HEADER_WEIGHT,
  ROW_HEADER_W,
  setTracking,
} from '../constants.js'
import { visibleCols, visibleRows, type Geometry } from '../geometry.js'
import type { SelMode } from '../selection.js'
import type { CellBlock } from '../types.js'
import { cellMidY, centredBaseline, createCapHeight } from './text-anchor.js'

const HEADER_FONT = `${HEADER_WEIGHT} ${HEADER_FONT_SIZE}px ${FONT_FAMILY}`
const MARKED_FONT = `${MARKED_HEADER_WEIGHT} ${HEADER_FONT_SIZE}px ${FONT_FAMILY}`

export interface HeaderPainter {
  drawColHeaders(
    c0Scroll: number,
    c1Scroll: number,
    fc: number,
    mainX: number,
    cssW: number,
    range: CellBlock,
    mode: SelMode,
  ): void
  drawRowHeaders(
    r0Scroll: number,
    r1Scroll: number,
    fr: number,
    mainY: number,
    cssH: number,
    range: CellBlock,
    mode: SelMode,
  ): void
  drawCorner(): void
}

export function createHeaderPainter(
  ctx: CanvasRenderingContext2D,
  {
    cw,
    rh,
    colX,
    rowY,
    totalRows,
    totalCols,
    hiddenByHandFrom,
  }: Pick<Geometry, 'cw' | 'rh' | 'colX' | 'rowY' | 'totalRows' | 'totalCols' | 'hiddenByHandFrom'>,
): HeaderPainter {
  const capHeight = createCapHeight(ctx)

  function drawColHeaders(
    c0Scroll: number,
    c1Scroll: number,
    fc: number,
    mainX: number,
    cssW: number,
    range: CellBlock,
    mode: SelMode,
  ): void {
    const full = mode === 'col' || mode === 'all'
    ctx.fillStyle = COLORS.headerBg
    ctx.fillRect(ROW_HEADER_W + 1, 0, cssW, COL_HEADER_H)
    ctx.font = HEADER_FONT
    setTracking(ctx, HEADER_FONT_SIZE)
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'center'

    ctx.save()
    ctx.beginPath()
    ctx.rect(mainX, 0, Math.max(0, cssW - mainX), COL_HEADER_H)
    ctx.clip()
    const accent = mode === 'cell'
    const scrolled = _headerCols(Math.max(c0Scroll, fc), c1Scroll)
    for (const c of scrolled) _drawOneColHeader(c, range, full)
    const shift = fc > 0 ? colX(fc - 1) + cw(fc - 1) - colX(fc) : 0
    const ux = (c: number) => colX(c) + (c >= fc ? shift : 0)
    const onFull = (c: number) => full && c >= range.c0 && c <= range.c1
    const nextOnFull = (c: number) => full && _firstShownIn(c, range.c0, range.c1, ux)
    _drawColMarkers(Math.max(c0Scroll, fc), c1Scroll, fc === 0, onFull, nextOnFull)
    ctx.restore()

    const frozen = _headerCols(0, fc - 1)
    for (const c of frozen) _drawOneColHeader(c, range, full)
    _drawColMarkers(0, fc - 1, fc > 0, onFull, nextOnFull)

    ctx.strokeStyle = COLORS.gridLine
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(ROW_HEADER_W, COL_HEADER_H + 0.5)
    ctx.lineTo(cssW, COL_HEADER_H + 0.5)
    ctx.stroke()

    if (!accent) return
    const marked = (c: number) => c >= range.c0 && c <= range.c1
    ctx.save()
    ctx.beginPath()
    ctx.rect(mainX, 0, Math.max(0, cssW - mainX), COL_HEADER_H + HEADER_ACCENT_W)
    ctx.clip()
    for (const c of scrolled.filter(marked))
      _accent(colX(c), COL_HEADER_H, cw(c) + 1, HEADER_ACCENT_W)
    ctx.restore()
    for (const c of frozen.filter(marked))
      _accent(colX(c), COL_HEADER_H, cw(c) + 1, HEADER_ACCENT_W)
  }

  function _headerCols(c0: number, c1: number): number[] {
    const out: number[] = []
    for (const c of visibleCols({ colX, cw }, c0, c1)) {
      if (c > c0 && cw(c - 1) === 0) out.push(c - 1)
      out.push(c)
    }
    if (c1 >= c0 && cw(c1) === 0) out.push(c1)
    return out
  }

  function _drawOneColHeader(c: number, range: CellBlock, full: boolean): void {
    const x = colX(c),
      w = cw(c)
    const marked = c >= range.c0 && c <= range.c1
    const start = colX(range.c0),
      end = colX(range.c1) + cw(range.c1)
    const first = marked && full && x === start
    const onEdge = full && (x + w === start || (x + w === end && (marked || w === 0)))
    if (marked && full) _markHeader(first ? x : x + 1, 0, first ? w + 1 : w, COL_HEADER_H, full)
    else if (marked) _markHeader(x + 1, 0, w - 1, COL_HEADER_H, full)
    else _plainLabel()
    if (w > 0) ctx.fillText(colLabel(c), x + w / 2, centredBaseline(COL_HEADER_H / 2, capHeight()))
    if (!onEdge) _drawColHeaderSeparator(x, w, _separatorColour(marked && c < range.c1, full))
  }

  function _accent(x: number, y: number, w: number, h: number): void {
    ctx.fillStyle = COLORS.selBorder
    ctx.fillRect(x, y, w, h)
  }

  function _separatorColour(inside: boolean, full: boolean): string {
    if (!inside) return COLORS.gridLine
    return full ? COLORS.fullHeaderLine : COLORS.activeHeaderLine
  }

  function _drawColHeaderSeparator(x: number, w: number, line: string): void {
    ctx.strokeStyle = line
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x + w + 0.5, 0)
    ctx.lineTo(x + w + 0.5, COL_HEADER_H)
    ctx.stroke()
  }

  function _drawColMarkers(
    c0: number,
    c1: number,
    withFirst: boolean,
    onFull: (c: number) => boolean,
    nextOnFull: (c: number) => boolean,
  ): void {
    const at = (x: number, before: boolean, after: boolean) =>
      _drawHiddenChevronsV(x, COL_HEADER_H / 2, before, after)
    if (withFirst && cw(0) === 0) at(colX(0), false, nextOnFull(0))
    for (const c of visibleCols({ colX, cw }, c0, c1)) {
      if (c + 1 < totalCols() && cw(c + 1) === 0) at(colX(c) + cw(c), onFull(c), nextOnFull(c + 1))
    }
  }

  function _firstShownIn(
    from: number,
    i0: number,
    i1: number,
    start: (i: number) => number,
  ): boolean {
    if (i0 < 0 || i1 < from) return false
    return (i0 <= from || start(i0) === start(from)) && start(i1 + 1) > start(from)
  }

  function _markerColour(onFull: boolean): string {
    return onFull ? COLORS.fullHeaderMarker : COLORS.headerText
  }

  function _markHeader(x: number, y: number, w: number, h: number, full: boolean): void {
    ctx.fillStyle = full ? COLORS.fullHeader : COLORS.activeHeader
    ctx.fillRect(x, y, w, h)
    ctx.font = MARKED_FONT
    ctx.fillStyle = full ? COLORS.fullHeaderText : COLORS.activeHeaderText
  }

  function _plainLabel(): void {
    ctx.font = HEADER_FONT
    ctx.fillStyle = COLORS.headerText
  }

  function drawRowHeaders(
    r0Scroll: number,
    r1Scroll: number,
    fr: number,
    mainY: number,
    cssH: number,
    range: CellBlock,
    mode: SelMode,
  ): void {
    const full = mode === 'row' || mode === 'all'
    ctx.fillStyle = COLORS.headerBg
    ctx.fillRect(0, COL_HEADER_H + 1, ROW_HEADER_W, cssH)
    ctx.font = HEADER_FONT
    setTracking(ctx, HEADER_FONT_SIZE)
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'center'

    ctx.save()
    ctx.beginPath()
    ctx.rect(0, mainY, ROW_HEADER_W, Math.max(0, cssH - mainY))
    ctx.clip()
    const rows = visibleRows({ rowY, rh }, Math.max(r0Scroll, fr), r1Scroll)
    const accent = mode === 'cell'
    for (const r of rows) _drawOneRowHeader(r, range, full)
    const shift = fr > 0 ? rowY(fr - 1) + rh(fr - 1) - rowY(fr) : 0
    const uy = (r: number) => rowY(r) + (r >= fr ? shift : 0)
    const onFull = (r: number) => full && r >= range.r0 && r <= range.r1
    const nextOnFull = (r: number) => full && _firstShownIn(r, range.r0, range.r1, uy)
    _drawRowMarkers(rows, fr === 0, onFull, nextOnFull)
    ctx.restore()

    const frozen = Array.from({ length: fr }, (_, r) => r)
    for (const r of frozen) _drawOneRowHeader(r, range, full)
    _drawRowMarkers(frozen, fr > 0, onFull, nextOnFull)

    ctx.strokeStyle = COLORS.gridLine
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(ROW_HEADER_W + 0.5, COL_HEADER_H + 1)
    ctx.lineTo(ROW_HEADER_W + 0.5, cssH)
    ctx.stroke()

    if (!accent) return
    const marked = (r: number) => rh(r) > 0 && r >= range.r0 && r <= range.r1
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, mainY, ROW_HEADER_W + HEADER_ACCENT_W, Math.max(0, cssH - mainY))
    ctx.clip()
    for (const r of rows.filter(marked)) _accent(ROW_HEADER_W, rowY(r), HEADER_ACCENT_W, rh(r) + 1)
    ctx.restore()
    for (const r of frozen.filter(marked))
      _accent(ROW_HEADER_W, rowY(r), HEADER_ACCENT_W, rh(r) + 1)
  }

  function _drawOneRowHeader(r: number, range: CellBlock, full: boolean): void {
    const y = rowY(r),
      h = rh(r)
    if (h === 0) return
    const marked = r >= range.r0 && r <= range.r1
    const start = rowY(range.r0),
      end = rowY(range.r1) + rh(range.r1)
    const first = marked && full && y === start
    const onEdge = full && (y + h === start || (y + h === end && marked))
    if (marked && full) _markHeader(0, first ? y : y + 1, ROW_HEADER_W, first ? h + 1 : h, full)
    else if (marked) _markHeader(0, y + 1, ROW_HEADER_W, h - 1, full)
    else _plainLabel()
    ctx.fillText(String(r + 1), ROW_HEADER_W / 2, centredBaseline(cellMidY(y, h), capHeight()))
    if (!onEdge) _drawRowHeaderSeparator(y, h, _separatorColour(marked && r < range.r1, full))
  }

  function _drawRowHeaderSeparator(y: number, h: number, line: string): void {
    ctx.strokeStyle = line
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(0, y + h + 0.5)
    ctx.lineTo(ROW_HEADER_W, y + h + 0.5)
    ctx.stroke()
  }

  function _drawRowMarkers(
    rows: number[],
    withFirst: boolean,
    onFull: (r: number) => boolean,
    nextOnFull: (r: number) => boolean,
  ): void {
    const at = (y: number, before: boolean, after: boolean) =>
      _drawHiddenChevronsH(ROW_HEADER_W / 2, y, before, after)
    if (withFirst && hiddenByHandFrom(0)) at(rowY(0), false, nextOnFull(0))
    for (const r of rows) {
      const h = rh(r)
      if (h > 0 && r + 1 < totalRows() && hiddenByHandFrom(r + 1))
        at(rowY(r) + h, onFull(r), nextOnFull(r + 1))
    }
  }

  function drawCorner(): void {
    ctx.fillStyle = COLORS.headerBg
    ctx.fillRect(0, 0, ROW_HEADER_W, COL_HEADER_H)
    ctx.strokeStyle = COLORS.gridLine
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(ROW_HEADER_W + 0.5, 0)
    ctx.lineTo(ROW_HEADER_W + 0.5, COL_HEADER_H)
    ctx.moveTo(0, COL_HEADER_H + 0.5)
    ctx.lineTo(ROW_HEADER_W, COL_HEADER_H + 0.5)
    ctx.stroke()
  }

  function _drawHiddenChevronsV(bx: number, by: number, before: boolean, after: boolean): void {
    const sz = 3
    ctx.fillStyle = _markerColour(before)
    ctx.beginPath()
    ctx.moveTo(bx - 2, by - sz)
    ctx.lineTo(bx - 2 - sz, by)
    ctx.lineTo(bx - 2, by + sz)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = _markerColour(after)
    ctx.beginPath()
    ctx.moveTo(bx + 2, by - sz)
    ctx.lineTo(bx + 2 + sz, by)
    ctx.lineTo(bx + 2, by + sz)
    ctx.closePath()
    ctx.fill()
  }

  function _drawHiddenChevronsH(bx: number, by: number, before: boolean, after: boolean): void {
    const sz = 3
    ctx.fillStyle = _markerColour(before)
    ctx.beginPath()
    ctx.moveTo(bx - sz, by - 2)
    ctx.lineTo(bx, by - 2 - sz)
    ctx.lineTo(bx + sz, by - 2)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = _markerColour(after)
    ctx.beginPath()
    ctx.moveTo(bx - sz, by + 2)
    ctx.lineTo(bx, by + 2 + sz)
    ctx.lineTo(bx + sz, by + 2)
    ctx.closePath()
    ctx.fill()
  }

  return { drawColHeaders, drawRowHeaders, drawCorner }
}
