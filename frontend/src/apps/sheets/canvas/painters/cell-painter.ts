import { checkRule } from '../../engine/validation.js'
import { cellId, cellKey, parseCellId } from '../../utils/cells.js'
import { getTextWrap, lineHeightFor, wrapLines } from '../../utils/text-wrap.js'
import { COLORS } from '../constants.js'
import { visibleCols, visibleRows, type Geometry } from '../geometry.js'
import type { Cell } from '../selection.js'
import type {
  BorderSpec,
  CellFormat,
  CellProvider,
  CellValue,
  CondFormat,
  MergeInfo,
} from '../types.js'
import { createCellDecorations } from './cell-decorations.js'
import { cellBox, cellText } from './cell-text-box.js'
import { inkFor, setCellFont, vanishesInDark } from './cell-text-style.js'
import { cellMidY, centredBaseline, createCapHeight, firstLineMid } from './text-anchor.js'

export interface CellPainter {
  drawRegionCells(
    r0: number,
    c0: number,
    r1: number,
    c1: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
    getDiffFor: ((id: string) => boolean) | null,
    hideText?: Cell | null,
    paneStart?: number,
    paneEnd?: number,
  ): void
  drawRegionBorders(r0: number, c0: number, r1: number, c1: number, cells: CellProvider): void
}

interface CellGeom {
  id: string
  val: CellValue
  fmt: CellFormat
  condFmt: CondFormat | null | undefined
  merge: MergeInfo | null | undefined
  x: number
  y: number
  w: number
  h: number
}

type Point = [x: number, y: number]

const SPILL_SCAN_PX = 1000
const SPILL_SCAN_COLS = 50

const BORDER_DASH = new Map([
  ['dashed', [4, 2]],
  ['dotted', [1, 2]],
])

type PaintGeometry = Pick<Geometry, 'cw' | 'rh' | 'colX' | 'rowY' | 'totalCols'>

export function createCellPainter(ctx: CanvasRenderingContext2D, geo: PaintGeometry): CellPainter {
  const { cw, rh, colX, rowY, totalCols } = geo
  const deco = createCellDecorations(ctx)
  const capHeight = createCapHeight(ctx)

  function drawRegionCells(
    r0: number,
    c0: number,
    r1: number,
    c1: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
    getDiffFor: ((id: string) => boolean) | null,
    hideText: Cell | null = null,
    paneStart = c0,
    paneEnd = c1,
  ): void {
    ctx.textBaseline = 'middle'
    const isGridHidden = !!cells.hidesGridlines?.()
    const rows = visibleRows(geo, r0, r1)
    const cols = visibleCols(geo, c0, c1)
    const gaps = cols.filter((c) => c > c0 && cw(c - 1) === 0)
    for (const r of rows) {
      for (const c of _withHiddenMasters(r, cols, gaps, c0, cells))
        _paintBgAt(r, c, getVal, cells, getDiffFor, isGridHidden)
    }
    for (const r of rows) {
      const fromLeft =
        paneStart < c0 && !_blocksOverflow(r, c0, getVal, cells)
          ? _spillSource(r, c0 - 1, -1, paneStart, getVal, cells)
          : -1
      const fromRight =
        paneEnd > c1 && !_blocksOverflow(r, c1, getVal, cells)
          ? _spillSource(r, c1 + 1, 1, Math.min(paneEnd, totalCols() - 1), getVal, cells)
          : -1
      for (const src of [fromLeft, _spillsLeft(r, fromRight, getVal, cells) ? fromRight : -1]) {
        if (src >= 0 && !(hideText && hideText.r === r && hideText.c === src))
          _paintTextAt(r, src, getVal, cells)
      }
      for (const c of _withHiddenMasters(r, cols, gaps, c0, cells)) {
        if (hideText && hideText.r === r && hideText.c === c) continue
        _paintTextAt(r, c, getVal, cells)
      }
    }
  }

  function _withHiddenMasters(
    r: number,
    cols: number[],
    gaps: number[],
    c0: number,
    cells: CellProvider,
  ): number[] {
    const masters: number[] = []
    for (const c of gaps) {
      const p = parseCellId(cells.getMasterId?.(cellId(r, c)) ?? '')
      if (p && p.row === r && p.col >= c0 && cw(p.col) === 0 && !masters.includes(p.col))
        masters.push(p.col)
    }
    return masters.length ? [...cols, ...masters].sort((a, b) => a - b) : cols
  }

  function _spillSource(
    r: number,
    from: number,
    step: 1 | -1,
    stop: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): number {
    let width = 0
    for (let c = from; step < 0 ? c >= stop : c <= stop; c += step) {
      if (width >= SPILL_SCAN_PX || Math.abs(c - from) >= SPILL_SCAN_COLS)
        return _usedSpillSource(r, c, step, stop, getVal, cells)
      const id = cellId(r, c)
      const v = getVal(id)
      if (v == null || v === '') {
        width += cw(c)
        continue
      }
      return _spillSourceAt(id, c, cells)
    }
    return -1
  }

  function _usedSpillSource(
    r: number,
    from: number,
    step: 1 | -1,
    stop: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): number {
    const keys = cells.getUsedKeys?.()
    if (!keys) return -1
    const base = cellKey(r, 0)
    let lo = 0
    let hi = keys.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (keys[mid]! < base + from) lo = mid + 1
      else hi = mid
    }
    let i = step > 0 ? lo : keys[lo] === base + from ? lo : lo - 1
    for (; i >= 0 && i < keys.length; i += step) {
      const c = keys[i]! - base
      if (step < 0 ? c < stop : c > stop) return -1
      const id = cellId(r, c)
      const v = getVal(id)
      if (v != null && v !== '') return _spillSourceAt(id, c, cells)
    }
    return -1
  }

  function _spillsLeft(
    r: number,
    c: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): boolean {
    if (c < 0) return false
    const id = cellId(r, c)
    const align = cells.getCondFormat?.(id, getVal(id) ?? '')?.align || cells.getStyle?.(id)?.align
    return align === 'right' || align === 'center'
  }

  function _spillSourceAt(id: string, c: number, cells: CellProvider): number {
    return cells.isSlave?.(id) || cells.getMergeInfo?.(id) ? -1 : c
  }

  function drawRegionBorders(
    r0: number,
    c0: number,
    r1: number,
    c1: number,
    cells: CellProvider,
  ): void {
    if (!cells.getStyle) return
    const cols = visibleCols(geo, c0, c1)
    const gaps = cols.filter((c) => c > c0 && cw(c - 1) === 0)
    for (const r of visibleRows(geo, r0, r1)) {
      for (const c of _withHiddenMasters(r, cols, gaps, c0, cells)) _drawCellBorders(r, c, cells)
    }
  }

  function _cellGeom(
    r: number,
    c: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): CellGeom | null {
    const id = cellId(r, c)
    if (cells.isSlave?.(id)) return null
    const merge = cells.getMergeInfo?.(id)
    const val = getVal(id)
    const fmt = cells.getStyle?.(id) || {}
    const { x, y, w, h } = cellBox(r, c, merge, geo)
    const condFmt = cells.getCondFormat?.(id, val ?? '')
    return { id, val, fmt, condFmt, merge, x, y, w, h }
  }

  function _paintBgAt(
    r: number,
    c: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
    getDiffFor: ((id: string) => boolean) | null,
    isGridHidden: boolean,
  ): void {
    const g = _cellGeom(r, c, getVal, cells)
    if (!g) return
    const { id, val, fmt, condFmt, merge, x, y, w, h } = g
    _drawCellBackground(x, y, w, h, merge, fmt, condFmt, isGridHidden)
    if (condFmt?.dataBar) deco.drawDataBar(x, y, w, h, condFmt.dataBar)
    if (getDiffFor?.(id)) deco.drawDiffOverlay(x, y, w, h)
    if (cells.getComment?.(id)) deco.drawCommentTriangle(x, y, w)
    const rule = cells.getValidation?.(id)
    if (rule) {
      const has = val != null && String(val) !== ''
      const invalid = has && !checkRule(rule, val).valid
      if (rule.type === 'list') {
        if (has) deco.drawValidationChip(x, y, w, h, String(val), fmt, !invalid, rule)
        else deco.drawDropdownArrow(x, y, w, h)
      } else if (rule.type === 'checkbox') {
        deco.drawCheckbox(x, y, w, h, String(val).toUpperCase() === 'TRUE')
        if (invalid) deco.drawInvalidTriangle(x, y)
      } else if (invalid) {
        deco.drawInvalidTriangle(x, y)
      }
    }
    if (condFmt?.icon) deco.drawCellIcon(x, y, h, condFmt.icon)
  }

  function _paintTextAt(
    r: number,
    c: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): void {
    const g = _cellGeom(r, c, getVal, cells)
    if (!g || g.w === 0) return
    const { id, val, fmt, condFmt, x, y, w, h } = g
    const spark = cells.getSparkline?.(id)
    if (spark) {
      deco.drawSparkline(x, y, w, h, spark)
      return
    }
    if (val == null || val === '') return
    const vtype = cells.getValidation?.(id)?.type
    if (vtype === 'list' || vtype === 'checkbox') return
    let s = String(val)
    const text = cellText(id, s, fmt, condFmt, cells)
    const efmt: CellFormat = { ...text.fmt, align: text.drawnAlign }
    const { isNumber, iconInset, rightInset } = text
    setCellFont(ctx, efmt)
    const mode = getTextWrap(efmt)
    if (isNumber && mode !== 'wrap') {
      s = _fitNumber(s, w - iconInset - rightInset - 8)
    }
    if (mode === 'wrap' || (mode === 'clip' && s.includes('\n'))) {
      _drawWrappedText(s, x + iconInset, y, w - iconInset, h, efmt, rightInset, mode === 'wrap')
      return
    }
    if (s.includes('\n')) {
      _drawSpillingLines(
        r,
        c,
        x + iconInset,
        y,
        w - iconInset,
        h,
        s,
        efmt,
        rightInset,
        getVal,
        cells,
      )
      return
    }
    let drawX = x + iconInset
    let drawW = w - iconInset
    if (mode === 'overflow') {
      const textW = ctx.measureText(s).width + 8
      const inside = drawW - rightInset
      if (textW > inside) {
        const ext = _overflowExtension(r, c, efmt.align, textW - inside, getVal, cells)
        drawX -= ext.left
        drawW += ext.left + ext.right
        if (ext.left || ext.right) {
          _drawSpillingText(r, c, x, drawX, y, drawW, h, s, efmt, rightInset, getVal, cells)
          return
        }
      }
    }
    _drawCellText(drawX, y, drawW, h, s, efmt, rightInset)
  }

  function _drawSpillingLines(
    r: number,
    c: number,
    x: number,
    y: number,
    w: number,
    h: number,
    s: string,
    fmt: CellFormat,
    rightInset: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): void {
    const lines = s.split('\n')
    const lineH = lineHeightFor(fmt)
    const startY = firstLineMid(y, h, fmt.valign, lines.length, lineH)
    const inside = w - rightInset
    const ink = ctx.fillStyle
    lines.forEach((line, i) => {
      let drawX = x
      let drawW = w
      const textW = ctx.measureText(line).width + 8
      if (textW > inside) {
        const ext = _overflowExtension(r, c, fmt.align, textW - inside, getVal, cells)
        drawX -= ext.left
        drawW += ext.left + ext.right
      }
      ctx.fillStyle = ink
      const lineY = startY + i * lineH
      _drawSpillingText(r, c, x, drawX, y, drawW, h, line, fmt, rightInset, getVal, cells, lineY)
    })
  }

  function _drawSpillingText(
    r: number,
    c: number,
    cellX: number,
    drawX: number,
    y: number,
    drawW: number,
    h: number,
    s: string,
    fmt: CellFormat,
    rightInset: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
    lineY?: number,
  ): void {
    const end = drawX + drawW
    let nc = c
    let x = cellX
    while (nc > 0 && x > drawX) x -= cw(--nc)
    const bands: { x0: number; x1: number; fmt: CellFormat; ink: string }[] = []
    for (; x < end && nc < totalCols(); x += cw(nc++)) {
      if (cw(nc) === 0) continue
      const over = nc === c ? fmt : _onFillOf(r, nc, fmt, getVal, cells)
      const ink = inkFor(over)
      const last = bands.at(-1)
      if (last?.ink === ink) last.x1 = x + cw(nc)
      else bands.push({ x0: x, x1: x + cw(nc), fmt: over, ink })
    }
    if (bands.length < 2) {
      _drawCellText(drawX, y, drawW, h, s, fmt, rightInset, undefined, lineY)
      return
    }
    for (const band of bands) {
      ctx.fillStyle = band.ink
      _drawCellText(drawX, y, drawW, h, s, band.fmt, rightInset, [band.x0, band.x1], lineY)
    }
  }

  function _onFillOf(
    r: number,
    c: number,
    fmt: CellFormat,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): CellFormat {
    const id = cellId(r, c)
    const fill =
      cells.getCondFormat?.(id, getVal(id) ?? '')?.backgroundColor ||
      cells.getStyle?.(id)?.backgroundColor
    const over: CellFormat = { ...fmt }
    delete over.backgroundColor
    if (fill) over.backgroundColor = fill
    return over
  }

  interface OverflowExtensionResult {
    left: number
    right: number
  }

  function _overflowExtension(
    r: number,
    c: number,
    align: string | undefined,
    needed: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): OverflowExtensionResult {
    const out = { left: 0, right: 0 }
    if (align === 'left' || align === 'center') {
      let nc = c + 1
      const want = align === 'center' ? needed / 2 : needed
      while (out.right < want && nc < totalCols()) {
        if (_blocksOverflow(r, nc, getVal, cells)) break
        out.right += cw(nc)
        nc++
      }
    }
    if (align === 'right' || align === 'center') {
      const want = align === 'center' ? needed - out.right : needed
      let nc = c - 1
      while (out.left < want && nc >= 0) {
        if (_blocksOverflow(r, nc, getVal, cells)) break
        out.left += cw(nc)
        nc--
      }
    }
    return out
  }

  function _blocksOverflow(
    r: number,
    c: number,
    getVal: (id: string) => CellValue,
    cells: CellProvider,
  ): boolean {
    if (c < 0 || c >= totalCols()) return true
    const id = cellId(r, c)
    if (cells.isSlave?.(id)) return true
    if (cells.getMergeInfo?.(id)) return true
    if (cells.getSparkline?.(id) || cells.getValidation?.(id)?.type === 'checkbox') return true
    const v = getVal(id)
    return v != null && v !== ''
  }

  function _drawCellBackground(
    x: number,
    y: number,
    w: number,
    h: number,
    merge: MergeInfo | null | undefined,
    fmt: CellFormat,
    condFmt: CondFormat | null | undefined,
    isGridHidden: boolean,
  ): void {
    if (merge) {
      ctx.fillStyle = COLORS.white
      ctx.fillRect(x + 1, y + 1, w - 1, h - 1)
    }
    const bg = condFmt?.backgroundColor || fmt.backgroundColor
    if (bg) {
      ctx.fillStyle = bg
      if (isGridHidden) ctx.fillRect(x, y, w + 1, h + 1)
      else ctx.fillRect(x + 1, y + 1, w - 1, h - 1)
    }
  }

  function _fitNumber(s: string, room: number): string {
    if (ctx.measureText(s).width <= room) return s
    const decimals = Number.isSafeInteger(Math.trunc(Number(s)))
      ? (/^-?\d+\.(\d+)$/.exec(s)?.[1]?.length ?? 0)
      : 0
    for (let places = decimals - 1; places >= 0; places--) {
      const rounded = Number(s)
        .toFixed(places)
        .replace(/\.(\d*?)0+$/, (_, kept) => (kept ? `.${kept}` : ''))
      if (ctx.measureText(rounded).width <= room) return rounded
    }
    const hash = ctx.measureText('#').width || 1
    return '#'.repeat(Math.max(1, Math.floor(room / hash)))
  }

  function _drawCellText(
    x: number,
    y: number,
    w: number,
    h: number,
    val: string,
    fmt: CellFormat,
    rightInset = 0,
    span?: [number, number],
    lineY?: number,
  ): void {
    ctx.save()
    ctx.beginPath()
    if (lineY === undefined) ctx.rect(x + 1, y, Math.max(0, w - 2 - rightInset), h)
    else ctx.rect(x + 1, y + 1, Math.max(0, w - 2 - rightInset), h - 2)
    ctx.clip()
    if (span) {
      ctx.beginPath()
      ctx.rect(span[0], y, span[1] - span[0], h)
      ctx.clip()
    }
    const anchor = _computeTextAnchor(x, y, w, h, fmt, rightInset)
    const { textX, textY, baseline, midY } =
      lineY === undefined
        ? anchor
        : {
            textX: anchor.textX,
            textY: centredBaseline(lineY, capHeight()),
            baseline: 'alphabetic' as const,
            midY: lineY,
          }
    ctx.textBaseline = baseline
    ctx.fillText(val, textX, textY)
    if (fmt.underline || fmt.strikethrough || fmt.hyperlink)
      _drawTextDecorations(fmt, val, textX, midY)
    ctx.restore()
  }
  interface ComputeTextAnchorResult {
    textX: number
    textY: number
    baseline: CanvasTextBaseline
    midY: number
  }

  function _computeTextAnchor(
    x: number,
    y: number,
    w: number,
    h: number,
    fmt: CellFormat,
    rightInset = 0,
  ): ComputeTextAnchorResult {
    const innerW = w - rightInset
    const textX =
      fmt.align === 'center' ? x + innerW / 2 : fmt.align === 'right' ? x + innerW - 4 : x + 4
    if (fmt.valign === 'top') return { textX, textY: y + 4, baseline: 'top', midY: y + 11 }
    if (fmt.valign === 'bottom')
      return { textX, textY: y + h - 4, baseline: 'bottom', midY: y + h - 11 }
    const midY = cellMidY(y, h)
    return { textX, textY: centredBaseline(midY, capHeight()), baseline: 'alphabetic', midY }
  }

  function _drawTextDecorations(fmt: CellFormat, val: string, textX: number, midY: number): void {
    const tw = ctx.measureText(val).width
    const lx0 = fmt.align === 'center' ? textX - tw / 2 : fmt.align === 'right' ? textX - tw : textX
    ctx.strokeStyle = inkFor(fmt)
    ctx.lineWidth = 1
    const crisp = (v: number) => Math.floor(v) + 0.5
    if (fmt.underline || fmt.hyperlink) {
      ctx.beginPath()
      ctx.moveTo(lx0, crisp(midY + 8))
      ctx.lineTo(lx0 + tw, crisp(midY + 8))
      ctx.stroke()
    }
    if (fmt.strikethrough) {
      ctx.beginPath()
      ctx.moveTo(lx0, crisp(midY + 1))
      ctx.lineTo(lx0 + tw, crisp(midY + 1))
      ctx.stroke()
    }
  }

  function _drawWrappedText(
    val: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fmt: CellFormat,
    rightInset = 0,
    softWrap = true,
  ): void {
    const innerW = w - rightInset
    const lines = softWrap
      ? wrapLines(val, innerW - 8, (t) => ctx.measureText(t).width)
      : String(val).split('\n')
    if (!lines.length) return
    const lineH = lineHeightFor(fmt)
    const startY = firstLineMid(y, h, fmt.valign, lines.length, lineH)
    const textX =
      fmt.align === 'center' ? x + innerW / 2 : fmt.align === 'right' ? x + innerW - 4 : x + 4
    const capH = capHeight()
    ctx.save()
    ctx.textBaseline = 'alphabetic'
    ctx.beginPath()
    ctx.rect(x + 1, y + 1, Math.max(0, w - 2 - rightInset), h - 2)
    ctx.clip()
    const decorate = fmt.underline || fmt.strikethrough || fmt.hyperlink
    lines.forEach((line, i) => {
      const lineY = startY + i * lineH
      ctx.fillText(line, textX, centredBaseline(lineY, capH))
      if (decorate) _drawTextDecorations(fmt, line, textX, lineY)
    })
    ctx.restore()
  }

  function _drawCellBorders(r: number, c: number, cells: CellProvider): void {
    const id = cellId(r, c)
    if (cells.isSlave?.(id)) return
    const fmt = cells.getStyle?.(id)
    if (!fmt) return

    const { borderTop, borderBottom, borderLeft, borderRight } = fmt
    if (!borderTop && !borderBottom && !borderLeft && !borderRight) return

    const merge = cells.getMergeInfo?.(id)
    const spanC = merge ? merge.colSpan : 1
    const spanR = merge ? merge.rowSpan : 1
    const xs = [colX(c)]
    const ys = [rowY(r)]
    for (let i = 0; i < spanC; i++) xs.push(xs[i]! + cw(c + i))
    for (let i = 0; i < spanR; i++) ys.push(ys[i]! + rh(r + i))
    const right = xs[spanC]!
    const bottom = ys[spanR]!

    const fill = fmt.backgroundColor
    if (borderTop) _drawBorderLine(_row(xs, ys[0]!), borderTop, fill)
    if (borderBottom) _drawBorderLine(_row(xs, bottom), borderBottom, fill)
    if (borderLeft) _drawBorderLine(_column(xs[0]!, ys), borderLeft, fill)
    if (borderRight) _drawBorderLine(_column(right, ys), borderRight, fill)
  }

  function _row(xs: number[], y: number): Point[] {
    return xs.map((x) => [x + 0.5, y + 0.5])
  }
  function _column(x: number, ys: number[]): Point[] {
    return ys.map((y) => [x + 0.5, y + 0.5])
  }

  function _drawBorderLine(points: Point[], border: BorderSpec, fill?: string): void {
    const { style = 'thin', color } = border
    const dash = BORDER_DASH.get(style)
    const stops = dash ? points : [points[0]!, points[points.length - 1]!]
    ctx.strokeStyle = !color || vanishesInDark(color, fill) ? COLORS.autoBorder : color
    ctx.lineWidth = style === 'thick' ? 3 : style === 'medium' ? 2 : 1
    if (dash) ctx.setLineDash(dash)
    ctx.beginPath()
    for (let i = 1; i < stops.length; i++) {
      ctx.moveTo(...stops[i - 1]!)
      ctx.lineTo(...stops[i]!)
    }
    ctx.stroke()
    if (dash) ctx.setLineDash([])
  }

  return { drawRegionCells, drawRegionBorders }
}
