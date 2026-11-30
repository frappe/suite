export const CHECKBOX = {
  maxSize: 16,
  minSize: 8,
  margin: 6,
}
interface CheckboxRectResult {
  x: number
  y: number
  size: number
}

export function checkboxRect(cellW: number, cellH: number): CheckboxRectResult {
  const size = Math.min(CHECKBOX.maxSize, cellH - CHECKBOX.margin, cellW - CHECKBOX.margin)
  return {
    x: (cellW - size) / 2,
    y: (cellH - size) / 2,
    size,
  }
}
