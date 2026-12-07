import { COL_HEADER_H, COLORS, ROW_HEADER_W } from '../constants.js'
import { visibleRows, type Geometry } from '../geometry.js'

export interface GridPainter {
  drawGridLines(r0: number, c0: number, r1: number, c1: number, cssW: number, cssH: number): void
  drawFreezeSeparators(frozW: number, frozH: number, cssW: number, cssH: number): void
}

export function createGridPainter(
  ctx: CanvasRenderingContext2D,
  { cw, rh, colX, rowY }: Pick<Geometry, 'cw' | 'rh' | 'colX' | 'rowY'>,
): GridPainter {
  function drawGridLines(
    r0: number,
    c0: number,
    r1: number,
    c1: number,
    cssW: number,
    cssH: number,
  ): void {
    ctx.strokeStyle = COLORS.gridLine
    ctx.lineWidth = 1
    ctx.beginPath()
    const bottoms = visibleRows({ rowY, rh }, r0, r1).map((r) => rowY(r) + rh(r))
    for (const y of [rowY(r0), ...bottoms]) {
      ctx.moveTo(ROW_HEADER_W, y + 0.5)
      ctx.lineTo(cssW, y + 0.5)
    }
    for (let c = c0; c <= c1 + 1; c++) {
      const x = (c <= c1 ? colX(c) : colX(c1) + cw(c1)) + 0.5
      ctx.moveTo(x, COL_HEADER_H)
      ctx.lineTo(x, cssH)
    }
    ctx.stroke()
  }

  function drawFreezeSeparators(frozW: number, frozH: number, cssW: number, cssH: number): void {
    ctx.strokeStyle = COLORS.freezeLine
    ctx.lineWidth = 2
    ctx.beginPath()
    if (frozW > 0) {
      const x = ROW_HEADER_W + frozW + 0.5
      ctx.moveTo(x, COL_HEADER_H)
      ctx.lineTo(x, cssH)
    }
    if (frozH > 0) {
      const y = COL_HEADER_H + frozH + 0.5
      ctx.moveTo(ROW_HEADER_W, y)
      ctx.lineTo(cssW, y)
    }
    ctx.stroke()
  }

  return { drawGridLines, drawFreezeSeparators }
}
