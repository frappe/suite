import {
  BIND_DISTANCE,
  bindTargetAt,
  isBindable,
  outlineSpotToward,
  spotAt,
  spotPoint,
} from './binding'
import type { Point } from './geometry'
import { outlineDepth } from './outline'
import { rectangleCenter } from './rectangle-interactions'
import { linePointAt, type LineBinding, type LineSpot } from './scene'
import { isDiamond, isEllipse, isLine, type Shape } from './selection'
import { shapeSnapBounds, snapPoint, type AlignmentGuide, type Bounds } from './snapping'

export const END_SNAP_DISTANCE = 8

export type EndSnapKind = 'corner' | 'middle' | 'center' | 'line-end' | 'line-middle'

export type EndSnap = { point: Point; kind: EndSnapKind; id: string; at?: LineSpot }

export type EndPlacement = {
  point: Point
  binding?: LineBinding
  snap?: EndSnap
  guides?: AlignmentGuide[]
}

const SIDE_MIDDLES: LineSpot[] = [
  [0.5, 0],
  [1, 0.5],
  [0.5, 1],
  [0, 0.5],
]
const BOX_CORNERS: LineSpot[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]
const DIAMOND_EDGE_MIDDLES: LineSpot[] = [
  [0.75, 0.25],
  [0.75, 0.75],
  [0.25, 0.75],
  [0.25, 0.25],
]

export function endSnapSpots(shape: Shape): EndSnap[] {
  if (isLine(shape))
    return [
      ...(shape.startBinding
        ? []
        : [{ point: shape.start, kind: 'line-end' as const, id: shape.id }]),
      ...(shape.endBinding ? [] : [{ point: shape.end, kind: 'line-end' as const, id: shape.id }]),
      { point: linePointAt(shape, 0.5), kind: 'line-middle', id: shape.id },
    ]
  if (!isBindable(shape)) return []
  const [corners, middles] = isEllipse(shape)
    ? [[], SIDE_MIDDLES]
    : isDiamond(shape)
      ? [SIDE_MIDDLES, DIAMOND_EDGE_MIDDLES]
      : [BOX_CORNERS, SIDE_MIDDLES]
  const spot = (at: LineSpot, kind: EndSnapKind): EndSnap => ({
    point: spotPoint(shape, at),
    kind,
    id: shape.id,
    at,
  })
  return [
    ...corners.map((at) => spot(at, 'corner')),
    ...middles.map((at) => spot(at, 'middle')),
    { point: rectangleCenter(shape), kind: 'center', id: shape.id, at: [0.5, 0.5] },
  ]
}

export function nearestEndSnap(
  shapes: readonly Shape[],
  pointer: Point,
  scale: number,
  excluded: readonly string[] = [],
): EndSnap | undefined {
  const reach = END_SNAP_DISTANCE / scale
  let best: EndSnap | undefined
  let bestDistance = Infinity
  for (let index = shapes.length - 1; index >= 0; index--) {
    const shape = shapes[index]!
    if (excluded.includes(shape.id) || !withinReach(shape, pointer, reach)) continue
    for (const spot of endSnapSpots(shape)) {
      const distance = Math.hypot(spot.point.x - pointer.x, spot.point.y - pointer.y)
      if (distance > reach || distance > bestDistance) continue
      if (distance === bestDistance && (best?.at || !spot.at)) continue
      best = spot
      bestDistance = distance
    }
  }
  return best
}

function withinReach(shape: Shape, pointer: Point, reach: number): boolean {
  const box = shapeSnapBounds(shape)
  return (
    !box ||
    (pointer.x >= box.left - reach &&
      pointer.x <= box.right + reach &&
      pointer.y >= box.top - reach &&
      pointer.y <= box.bottom + reach)
  )
}

export function placeLineEnd(
  shapes: readonly Shape[],
  pointer: Point,
  scale: number,
  options: { excluded?: readonly string[]; straight?: boolean; references?: Bounds[] } = {},
): EndPlacement {
  const excluded = options.excluded ?? []
  const snap = options.straight ? undefined : nearestEndSnap(shapes, pointer, scale, excluded)
  if (snap)
    return snap.at
      ? { point: { ...snap.point }, binding: { id: snap.id, at: snap.at }, snap }
      : { point: { ...snap.point }, snap }
  const target = bindTargetAt(shapes, pointer, scale, excluded)
  if (target) {
    const at =
      outlineDepth(target, pointer) > BIND_DISTANCE / scale
        ? spotAt(target, pointer)
        : outlineSpotToward(target, pointer)
    return { point: pointer, binding: { id: target.id, at } }
  }
  if (options.straight || !options.references) return { point: pointer }
  const aligned = snapPoint(pointer, options.references, scale)
  return { point: aligned.point, guides: aligned.alignmentGuides }
}
