import type { Point } from './geometry'
import { containsPoint, rectangleCenter, rotatePoint } from './rectangle-interactions'
import { diamondCorners, type RectangleShape } from './scene'
import { isDiamond, isEllipse } from './selection'

const CURVE_STEPS = 48
const SIDE_STEP = 1e-4
const MIN_FACING = 0.1

export function localOffset(shape: RectangleShape, point: Point): Point {
  const center = rectangleCenter(shape)
  const local = rotatePoint(point, center, -shape.rotation)
  return { x: local.x - center.x, y: local.y - center.y }
}

export function edgeScale(shape: RectangleShape, offset: Point): number | undefined {
  if (offset.x === 0 && offset.y === 0) return undefined
  const halfWidth = shape.width / 2
  const halfHeight = shape.height / 2
  if (halfWidth <= 0 || halfHeight <= 0) return 0
  if (isEllipse(shape))
    return 1 / Math.sqrt((offset.x / halfWidth) ** 2 + (offset.y / halfHeight) ** 2)
  if (isDiamond(shape))
    return 1 / (Math.abs(offset.x) / halfWidth + Math.abs(offset.y) / halfHeight)
  return Math.min(
    offset.x ? halfWidth / Math.abs(offset.x) : Infinity,
    offset.y ? halfHeight / Math.abs(offset.y) : Infinity,
  )
}

function segmentDistance(point: Point, from: Point, to: Point): number {
  const span = { x: to.x - from.x, y: to.y - from.y }
  const length = span.x * span.x + span.y * span.y
  const along = length
    ? Math.max(0, Math.min(1, ((point.x - from.x) * span.x + (point.y - from.y) * span.y) / length))
    : 0
  return Math.hypot(point.x - from.x - along * span.x, point.y - from.y - along * span.y)
}

export function outlineDistance(shape: RectangleShape, point: Point): number {
  if (containsPoint(shape, point)) return 0
  const offset = localOffset(shape, point)
  const halfWidth = shape.width / 2
  const halfHeight = shape.height / 2
  if (isEllipse(shape)) {
    const scale = edgeScale(shape, offset) ?? 0
    return Math.hypot(offset.x, offset.y) * Math.max(0, 1 - scale)
  }
  if (isDiamond(shape))
    return segmentDistance(
      { x: Math.abs(offset.x), y: Math.abs(offset.y) },
      { x: halfWidth, y: 0 },
      { x: 0, y: halfHeight },
    )
  return Math.hypot(
    Math.max(0, Math.abs(offset.x) - halfWidth),
    Math.max(0, Math.abs(offset.y) - halfHeight),
  )
}

export function outlineDepth(shape: RectangleShape, point: Point): number {
  if (!containsPoint(shape, point)) return 0
  const offset = localOffset(shape, point)
  const halfWidth = shape.width / 2
  const halfHeight = shape.height / 2
  if (isEllipse(shape)) {
    const scale = edgeScale(shape, offset)
    if (scale === undefined) return Math.min(halfWidth, halfHeight)
    return Math.hypot(offset.x, offset.y) * Math.max(0, scale - 1)
  }
  if (isDiamond(shape))
    return segmentDistance(
      { x: Math.abs(offset.x), y: Math.abs(offset.y) },
      { x: halfWidth, y: 0 },
      { x: 0, y: halfHeight },
    )
  return Math.min(halfWidth - Math.abs(offset.x), halfHeight - Math.abs(offset.y))
}

function cross(one: Point, other: Point): number {
  return one.x * other.y - one.y * other.x
}

function roundedBoxHit(shape: RectangleShape, direction: Point): Point {
  const halfWidth = shape.width / 2
  const halfHeight = shape.height / 2
  const scale = edgeScale(shape, direction) ?? 0
  const hit = { x: direction.x * scale, y: direction.y * scale }
  const radiusX = Math.min(Math.max(0, shape.cornerRadius), halfWidth)
  const radiusY = Math.min(Math.max(0, shape.cornerRadius), halfHeight)
  if (radiusX <= 0 || radiusY <= 0) return hit
  if (Math.abs(hit.x) <= halfWidth - radiusX || Math.abs(hit.y) <= halfHeight - radiusY) return hit
  const center = {
    x: Math.sign(hit.x) * (halfWidth - radiusX),
    y: Math.sign(hit.y) * (halfHeight - radiusY),
  }
  const a = (direction.x / radiusX) ** 2 + (direction.y / radiusY) ** 2
  const b = -2 * ((direction.x * center.x) / radiusX ** 2 + (direction.y * center.y) / radiusY ** 2)
  const c = (center.x / radiusX) ** 2 + (center.y / radiusY) ** 2 - 1
  const root = Math.sqrt(Math.max(0, b * b - 4 * a * c))
  const travel = (-b + root) / (2 * a)
  return { x: direction.x * travel, y: direction.y * travel }
}

function roundedDiamondHit(shape: RectangleShape, direction: Point): Point {
  const scale = edgeScale(shape, direction) ?? 0
  const hit = { x: direction.x * scale, y: direction.y * scale }
  const local = { ...shape, x: -shape.width / 2, y: -shape.height / 2 }
  for (const corner of diamondCorners(local)) {
    const turn = cross(corner.entry, corner.exit)
    if (
      !turn ||
      cross(corner.entry, direction) * turn < 0 ||
      cross(direction, corner.exit) * turn < 0
    )
      continue
    const at = (t: number) => ({
      x: (1 - t) ** 2 * corner.entry.x + 2 * (1 - t) * t * corner.vertex.x + t ** 2 * corner.exit.x,
      y: (1 - t) ** 2 * corner.entry.y + 2 * (1 - t) * t * corner.vertex.y + t ** 2 * corner.exit.y,
    })
    let low = 0
    let high = 1
    const side = Math.sign(cross(direction, at(low)))
    for (let step = 0; step < CURVE_STEPS; step++) {
      const middle = (low + high) / 2
      if (Math.sign(cross(direction, at(middle))) === side) low = middle
      else high = middle
    }
    return at((low + high) / 2)
  }
  return hit
}

function outlineHit(shape: RectangleShape, direction: Point): Point {
  if (isEllipse(shape)) {
    const scale = edgeScale(shape, direction) ?? 0
    return { x: direction.x * scale, y: direction.y * scale }
  }
  if (isDiamond(shape)) return roundedDiamondHit(shape, direction)
  return roundedBoxHit(shape, direction)
}

export function outlinePoint(shape: RectangleShape, aim: Point): Point {
  const center = rectangleCenter(shape)
  const offset = localOffset(shape, aim)
  if (offset.x === 0 && offset.y === 0) return center
  const hit = outlineHit(shape, offset)
  return rotatePoint({ x: center.x + hit.x, y: center.y + hit.y }, center, shape.rotation)
}

export function strokeEdgePoint(shape: RectangleShape, aim: Point, halfStroke: number): Point {
  const center = rectangleCenter(shape)
  const offset = localOffset(shape, aim)
  if (!offset.x && !offset.y) return center
  const edge = isDiamond(shape)
    ? diamondStrokeEdge(shape, offset, halfStroke)
    : outlineHit(grown(shape, halfStroke), offset)
  return rotatePoint({ x: center.x + edge.x, y: center.y + edge.y }, center, shape.rotation)
}

function grown(shape: RectangleShape, by: number): RectangleShape {
  return {
    ...shape,
    width: shape.width + 2 * by,
    height: shape.height + 2 * by,
    cornerRadius: shape.cornerRadius > 0 ? shape.cornerRadius + by : 0,
  }
}

function diamondStrokeEdge(shape: RectangleShape, direction: Point, halfStroke: number): Point {
  const hit = outlineHit(shape, direction)
  const length = Math.hypot(direction.x, direction.y)
  const ray = { x: direction.x / length, y: direction.y / length }
  const travel = Math.min(
    ...[-SIDE_STEP, SIDE_STEP].map((turn) => {
      const side = outlineHit(shape, turned(direction, turn))
      const along = { x: side.x - hit.x, y: side.y - hit.y }
      const span = Math.hypot(along.x, along.y)
      if (!span) return halfStroke
      const facing = Math.abs(along.y * ray.x - along.x * ray.y) / span
      return halfStroke / Math.max(MIN_FACING, facing)
    }),
  )
  return { x: hit.x + ray.x * travel, y: hit.y + ray.y * travel }
}

function turned(direction: Point, angle: number): Point {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return { x: direction.x * cos - direction.y * sin, y: direction.x * sin + direction.y * cos }
}
