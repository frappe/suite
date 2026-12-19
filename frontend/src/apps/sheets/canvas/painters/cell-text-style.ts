import { prefersLightInk } from '../../utils/contrast.js'
import { applyCellFont } from '../chip-geometry.js'
import { COLORS } from '../constants.js'
import type { CellFormat } from '../types.js'

export function inkFor(fmt: CellFormat): string {
  if (fmt.color) return fmt.color
  if (fmt.hyperlink) return COLORS.hyperlink
  const light = prefersLightInk(fmt.backgroundColor)
  if (light == null) return COLORS.cellText
  return light ? COLORS.inkOnDark : COLORS.inkOnLight
}

export function autoAlign(s: string, isNumber: boolean | undefined): 'left' | 'right' {
  if (isNumber !== undefined) return isNumber ? 'right' : 'left'
  return s !== '' && !isNaN(Number(s)) ? 'right' : 'left'
}

export function textAlignOf(align: string | undefined): CanvasTextAlign {
  return align === 'center' || align === 'right' ? align : 'left'
}

export function setCellFont(ctx: CanvasRenderingContext2D, fmt: CellFormat): void {
  applyCellFont(ctx, fmt)
  ctx.fillStyle = inkFor(fmt)
  ctx.textAlign = textAlignOf(fmt.align)
}
