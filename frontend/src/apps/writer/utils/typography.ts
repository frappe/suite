const NORMAL_LINE_HEIGHT = 1.2

export const DEFAULT_LINE_HEIGHT = 1.5

export function toLineSpacing(cssLineHeight: number | string | null | undefined): number {
  const css = Number(cssLineHeight) || DEFAULT_LINE_HEIGHT
  return Math.round((css / NORMAL_LINE_HEIGHT) * 100) / 100
}

export function toCssLineHeight(spacing: number | string | null | undefined): number {
  const multiple = Number(spacing)
  if (!multiple || multiple <= 0) return DEFAULT_LINE_HEIGHT
  return Math.round(multiple * NORMAL_LINE_HEIGHT * 1000) / 1000
}

export function cssLineHeight(value: number | string | null | undefined): number {
  const css = Number(value)
  return css > 0 ? css : DEFAULT_LINE_HEIGHT
}

export function toDocxLine(cssLineHeight: number | string | null | undefined): number {
  return Math.round((240 * (Number(cssLineHeight) || DEFAULT_LINE_HEIGHT)) / NORMAL_LINE_HEIGHT)
}

export function pxToTwips(px: number | string | null | undefined): number {
  return Math.round((parseFloat(String(px)) || 0) * 15)
}
