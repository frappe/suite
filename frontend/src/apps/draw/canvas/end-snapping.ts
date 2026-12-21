import {
  BIND_DISTANCE,
  bindTargetAt,
  isBindable,
  outlineDepth,
  outlineSpotToward,
  spotAt,
  spotPoint,
} from './binding'
import type { Point } from './geometry'
import { rectangleCenter } from './rectangle-interactions'
import { linePointAt, type LineBinding, type LineSpot } from './scene'
import { isDiamond, isEllipse, isLine, type Shape } from './selection'

export const END_SNAP_DISTANCE = 8

export type EndSnapKind = 'corner' | 'middle' | 'center' | 'line-end' | 'line-middle'

export type EndSnap = { point: Point; kind: EndSnapKind; id: string; at?: LineSpot }

export type EndPlacement = { point: Point; binding?: LineBinding; snap?: EndSnap }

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
      { point: shape.start, kind: 'line-end', id: shape.id },
      { point: shape.end, kind: 'line-end', id: shape.id },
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
    if (excluded.includes(shape.id)) continue
    for (const spot of endSnapSpots(shape)) {
      const distance = Math.hypot(spot.point.x - pointer.x, spot.point.y - pointer.y)
      if (distance > reach || distance >= bestDistance) continue
      best = spot
      bestDistance = distance
    }
  }
  return best
}

export function placeLineEnd(
  shapes: readonly Shape[],
  pointer: Point,
  scale: number,
  options: { excluded?: readonly string[] } = {},
): EndPlacement {
  const excluded = options.excluded ?? []
  const snap = nearestEndSnap(shapes, pointer, scale, excluded)
  if (snap)
    return snap.at
      ? { point: { ...snap.point }, binding: { id: snap.id, at: snap.at }, snap }
      : { point: { ...snap.point }, snap }
  const target = bindTargetAt(shapes, pointer, scale, excluded)
  if (!target) return { point: pointer }
  const at =
    outlineDepth(target, pointer) > BIND_DISTANCE / scale
      ? spotAt(target, pointer)
      : outlineSpotToward(target, pointer)
  return { point: pointer, binding: { id: target.id, at } }
}

export function placeInsideEnd(
  shapes: readonly Shape[],
  pointer: Point,
  scale: number,
  options: { excluded?: readonly string[] } = {},
): EndPlacement {
  const target = bindTargetAt(shapes, pointer, scale, options.excluded ?? [])
  if (!target || outlineDepth(target, pointer) <= BIND_DISTANCE / scale) return { point: pointer }
  return { point: pointer, binding: { id: target.id, at: spotAt(target, pointer) } }
}
