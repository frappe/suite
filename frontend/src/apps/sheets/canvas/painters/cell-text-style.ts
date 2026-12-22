import { isNearBlack, prefersLightInk } from '../../utils/contrast.js'
import { applyCellFont } from '../chip-geometry.js'
import { COLORS, isThemeToken } from '../constants.js'
import { isDarkTheme } from '../theme-watch.js'
import type { CellFormat } from '../types.js'

export function vanishesInDark(colour: string, fill: string | undefined): boolean {
  if (fill && !isThemeToken(fill)) return false
  return isDarkTheme() && isNearBlack(colour)
}

export function inkFor(fmt: CellFormat): string {
  if (fmt.color) return vanishesInDark(fmt.color, fmt.backgroundColor) ? COLORS.cellText : fmt.color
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
