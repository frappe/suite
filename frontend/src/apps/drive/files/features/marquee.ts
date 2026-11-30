export interface Point {
  x: number
  y: number
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface MarqueeItem {
  id: string
  box: Box
}

export function boxBetween(a: Point, b: Point): Box {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  }
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

export function marqueeSelection(input: {
  items: readonly MarqueeItem[]
  box: Box
  prior: readonly string[]
  additive: boolean
}): string[] {
  const hit = input.items.filter((item) => overlaps(item.box, input.box)).map((item) => item.id)
  if (!input.additive) return hit
  const kept = new Set(input.prior)
  return [...input.prior, ...hit.filter((id) => !kept.has(id))]
}
