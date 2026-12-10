import { DEFAULT_FONT_SIZE } from './constants.js'
import type { CellFormat, ValidationRule } from './types.js'

export const CHIP = {
  padX: 4,
  innerPad: 8,
  caretW: 16,
  maxH: 22,
  minH: 13,
}

const CHIP_PALETTE = [
  '#FCE8E6',
  '#FEF7E0',
  '#E6F4EA',
  '#E8F0FE',
  '#F3E8FD',
  '#FEEFE3',
  '#E4F7FB',
  '#FDE7F3',
]

export function chipPaletteColor(i: number): string {
  return (
    CHIP_PALETTE[((i % CHIP_PALETTE.length) + CHIP_PALETTE.length) % CHIP_PALETTE.length] ??
    '#E8F0FE'
  )
}

export function chipFont(fmt: CellFormat = {}): string {
  const weight = fmt.bold ? 'bold' : 'normal'
  const style = fmt.italic ? 'italic' : 'normal'
  const px = Math.max(8, Math.min(72, fmt.fontSize || DEFAULT_FONT_SIZE))
  const family = fmt.fontFamily || 'InterVar, Inter, ui-sans-serif, system-ui, sans-serif'
  return `${style} ${weight} ${px}px ${family}`
}

export function chipColor(
  value: unknown,
  rule?: Pick<ValidationRule, 'colors' | 'options'> | null,
): string {
  const s = String(value)
  const custom = rule?.colors?.[s]
  if (custom) return custom
  const i = rule?.options ? rule.options.indexOf(s) : -1
  if (i >= 0) return chipPaletteColor(i)
  let h = 0
  for (let k = 0; k < s.length; k++) h = (h * 31 + s.charCodeAt(k)) >>> 0
  return chipPaletteColor(h)
}
interface ChipMetricsResult {
  offsetX: number
  chipW: number
}

export function chipMetrics(
  ctx: CanvasRenderingContext2D,
  text: string,
  fmt: CellFormat | null | undefined,
  cellW: number,
): ChipMetricsResult {
  ctx.save()
  ctx.font = chipFont(fmt ?? {})
  const tw = ctx.measureText(text).width
  ctx.restore()
  const chipW = Math.min(cellW - CHIP.padX * 2, CHIP.innerPad + tw + CHIP.caretW)
  const align = fmt?.align || 'left'
  const offsetX =
    align === 'right'
      ? cellW - CHIP.padX - chipW
      : align === 'center'
        ? (cellW - chipW) / 2
        : CHIP.padX
  return { offsetX, chipW }
}
