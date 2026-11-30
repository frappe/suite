interface CellRect {
  x: number
  y: number
  width: number
  height: number
}

export interface OverlayRectStyle {
  top: string
  left: string
  width: string
  height: string
  borderRightWidth?: string
  borderBottomWidth?: string
}

export function overlayRectStyle(
  tl: CellRect,
  br: CellRect,
  {
    headerX,
    headerY,
    viewW,
    viewH,
  }: { headerX: number; headerY: number; viewW: number; viewH: number },
): OverlayRectStyle | null {
  const right = br.x + br.width
  const bottom = br.y + br.height
  if (bottom <= headerY || right <= headerX) return null

  const top = Math.max(tl.y, headerY)
  const left = Math.max(tl.x, headerX)
  const clampedRight = Math.min(right, viewW)
  const clampedBottom = Math.min(bottom, viewH)

  const style: OverlayRectStyle = {
    top: top + 'px',
    left: left + 'px',
    width: Math.max(0, clampedRight - left) + 'px',
    height: Math.max(0, clampedBottom - top) + 'px',
  }
  if (right > viewW) style.borderRightWidth = '0'
  if (bottom > viewH) style.borderBottomWidth = '0'
  return style
}
