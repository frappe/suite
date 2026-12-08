import type { CellBlock } from '../canvas/types'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface Spot {
  x: number
  y: number
}

export interface PlaceOptions {
  source: CellBlock
  size: { width: number; height: number }
  cellRect: (r: number, c: number) => Box
  hasValue: (r: number, c: number) => boolean
  view: { w: number; h: number }
  min: { x: number; y: number }
  gap?: number
  offset?: number
  avoid?: Box[]
}

const MAX_STEPS = 200

export function placeBeside(o: PlaceOptions): Spot {
  const right = _placeRight(o)
  if (right.x + o.size.width <= o.view.w) return right
  const below = _placeBelow(o)
  if (below.y + o.size.height <= o.view.h) return below
  return _placeInView(o, right.y)
}

function _placeInView(o: PlaceOptions, top: number) {
  const x = Math.max(o.min.x, o.view.w - o.size.width)
  let y = top
  for (let step = 0; step < MAX_STEPS; step++) {
    const box = _boxUnder(o, x, y)
    if (!box) break
    y = box.y + box.height + (o.gap ?? 16)
  }
  return { x, y }
}

function _placeRight(o: PlaceOptions) {
  const { source, cellRect, gap = 16, offset = 0 } = o
  const y = Math.max(o.min.y, cellRect(source.r0, source.c0).y) + offset
  let col = source.c1 + 1
  let x = Math.max(o.min.x, cellRect(source.r0, col).x + gap) + offset
  for (let step = 0; step < MAX_STEPS; step++) {
    const box = _boxUnder(o, x, y)
    if (box) {
      x = box.x + box.width + gap
      continue
    }
    const hit = _lastValueUnder(o, x, y, source.r0, col)
    if (!hit) return { x, y }
    col = hit.c + 1
    x = Math.max(o.min.x, cellRect(source.r0, col).x + gap) + offset
  }
  return { x, y }
}

function _placeBelow(o: PlaceOptions) {
  const { source, cellRect, gap = 16, offset = 0 } = o
  const x = Math.max(o.min.x, cellRect(source.r0, source.c0).x) + offset
  let row = source.r1 + 1
  let y = Math.max(o.min.y, cellRect(row, source.c0).y + gap) + offset
  for (let step = 0; step < MAX_STEPS; step++) {
    const box = _boxUnder(o, x, y)
    if (box) {
      y = box.y + box.height + gap
      continue
    }
    const hit = _lastValueUnder(o, x, y, row, source.c0)
    if (!hit) return { x, y }
    row = hit.r + 1
    y = Math.max(o.min.y, cellRect(row, source.c0).y + gap) + offset
  }
  return { x, y }
}

function _boxUnder(o: PlaceOptions, x: number, y: number) {
  const { width, height } = o.size
  return o.avoid?.find(
    (b) => x < b.x + b.width && x + width > b.x && y < b.y + b.height && y + height > b.y,
  )
}

function _lastValueUnder(o: PlaceOptions, x: number, y: number, r: number, c: number) {
  const { cellRect, hasValue, size } = o
  const end = { x: x + size.width, y: y + size.height }
  let r0 = r,
    c0 = c
  for (let i = 0; i < MAX_STEPS * 10; i++) {
    const rect = cellRect(r0, c)
    if (rect.y + rect.height > y) break
    r0++
  }
  for (let i = 0; i < MAX_STEPS * 10; i++) {
    const rect = cellRect(r, c0)
    if (rect.x + rect.width > x) break
    c0++
  }
  let lastRow = -1,
    lastCol = -1
  for (let rr = r0; cellRect(rr, c0).y < end.y && rr < r0 + MAX_STEPS * 10; rr++)
    for (let cc = c0; cellRect(rr, cc).x < end.x && cc < c0 + MAX_STEPS * 10; cc++)
      if (hasValue(rr, cc)) {
        lastRow = Math.max(lastRow, rr)
        lastCol = Math.max(lastCol, cc)
      }
  return lastRow < 0 ? null : { r: lastRow, c: lastCol }
}
