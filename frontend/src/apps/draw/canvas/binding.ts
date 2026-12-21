import type { Point } from './geometry'
import { containsPoint, rectangleCenter, rotatePoint } from './rectangle-interactions'
import {
  diamondCorners,
  type FreeDrawShape,
  type LineBinding,
  type LineShape,
  type LineSpot,
  type RectangleShape,
} from './scene'
import { isDiamond, isEllipse, isFreeDraw, isLine, type Shape } from './selection'

export const BIND_DISTANCE = 8
const BORDER_GAP = 4
const SPOT_EPSILON = 1e-9
const CURVE_STEPS = 48

export type BindableShape = Exclude<Shape, LineShape | FreeDrawShape>
export type LineEnd = 'startBinding' | 'endBinding'
export type ShapeLookup = (id: string) => RectangleShape | undefined

const ENDS: readonly LineEnd[] = ['startBinding', 'endBinding']

type Geometry = readonly [number, number, number, number, number, string]

interface FollowedShapes {
  lines?: LineShape[]
  geometry: Map<string, Geometry>
}

export interface ShapeFollower {
  reset: (shapes: readonly Shape[]) => void
  follow: (lines: readonly LineShape[], shapes: readonly Shape[]) => LineShape[] | undefined
}

export function isBindable(shape: Shape): shape is BindableShape {
  return !isLine(shape) && !isFreeDraw(shape)
}

function localOffset(shape: RectangleShape, point: Point): Point {
  const center = rectangleCenter(shape)
  const local = rotatePoint(point, center, -shape.rotation)
  return { x: local.x - center.x, y: local.y - center.y }
}

function edgeScale(shape: RectangleShape, offset: Point): number | undefined {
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

function outlineDistance(shape: RectangleShape, point: Point): number {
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

export function bindTargetAt(
  shapes: readonly Shape[],
  point: Point,
  scale: number,
  excluded?: string | readonly string[],
): BindableShape | undefined {
  const reach = BIND_DISTANCE / scale
  const skipped = typeof excluded === 'string' ? [excluded] : (excluded ?? [])
  for (let index = shapes.length - 1; index >= 0; index--) {
    const shape = shapes[index]!
    if (!isBindable(shape) || skipped.includes(shape.id)) continue
    if (outlineDistance(shape, point) <= reach) return shape
  }
  return undefined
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

function outsideBorder(shape: RectangleShape, point: Point): Point {
  const center = rectangleCenter(shape)
  const span = { x: point.x - center.x, y: point.y - center.y }
  const length = Math.hypot(span.x, span.y)
  if (!length) return point
  const gap = (shape.strokeWidth ?? 2) / 2 + BORDER_GAP
  return { x: point.x + (span.x / length) * gap, y: point.y + (span.y / length) * gap }
}

export function spotOf(binding: LineBinding | undefined): LineSpot | undefined {
  const at: unknown = binding?.at
  if (!Array.isArray(at) || at.length !== 2) return undefined
  const x: unknown = at[0]
  const y: unknown = at[1]
  return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)
    ? [x, y]
    : undefined
}

export function outlineSpotToward(shape: RectangleShape, point: Point): LineSpot {
  const offset = localOffset(shape, point)
  const scale = edgeScale(shape, offset)
  if (scale === undefined || !shape.width || !shape.height) return [0.5, 0.5]
  return [
    (offset.x * scale + shape.width / 2) / shape.width,
    (offset.y * scale + shape.height / 2) / shape.height,
  ]
}

export function spotAt(shape: RectangleShape, point: Point): LineSpot {
  const center = rectangleCenter(shape)
  const local = rotatePoint(point, center, -shape.rotation)
  return [
    shape.width ? (local.x - shape.x) / shape.width : 0.5,
    shape.height ? (local.y - shape.y) / shape.height : 0.5,
  ]
}

function spotPlace(shape: RectangleShape, spot: LineSpot): Point {
  const center = rectangleCenter(shape)
  return rotatePoint(
    { x: shape.x + spot[0] * shape.width, y: shape.y + spot[1] * shape.height },
    center,
    shape.rotation,
  )
}

export function isOutlineSpot(shape: RectangleShape, spot: LineSpot): boolean {
  const across = Math.abs(2 * spot[0] - 1)
  const down = Math.abs(2 * spot[1] - 1)
  const reach = isEllipse(shape)
    ? Math.hypot(across, down)
    : isDiamond(shape)
      ? across + down
      : Math.max(across, down)
  return Math.abs(reach - 1) <= SPOT_EPSILON
}

export function spotPoint(shape: RectangleShape, spot: LineSpot): Point {
  const place = spotPlace(shape, spot)
  return isOutlineSpot(shape, spot) ? outlinePoint(shape, place) : place
}

function aimOf(shape: RectangleShape, binding: LineBinding): Point {
  const spot = spotOf(binding)
  return spot ? spotPlace(shape, spot) : rectangleCenter(shape)
}

function attachedEnd(shape: RectangleShape, binding: LineBinding, aim: Point): Point {
  const spot = spotOf(binding)
  if (spot && !isOutlineSpot(shape, spot)) return spotPlace(shape, spot)
  return outsideBorder(shape, outlinePoint(shape, spot ? spotPlace(shape, spot) : aim))
}

function carriedCurve(line: LineShape, start: Point, end: Point): LineShape['curve'] {
  if (typeof line.curve !== 'object' || !line.curve) return line.curve
  const span = { x: line.end.x - line.start.x, y: line.end.y - line.start.y }
  const length = span.x * span.x + span.y * span.y
  if (!length) return { ...line.curve }
  const offset = { x: line.curve.x - line.start.x, y: line.curve.y - line.start.y }
  const along = (offset.x * span.x + offset.y * span.y) / length
  const across = (offset.y * span.x - offset.x * span.y) / length
  const next = { x: end.x - start.x, y: end.y - start.y }
  return {
    x: start.x + along * next.x - across * next.y,
    y: start.y + along * next.y + across * next.x,
  }
}

export function routeLine(line: LineShape, shapeOf: ShapeLookup): LineShape {
  const startShape = line.startBinding && shapeOf(line.startBinding.id)
  const endShape = line.endBinding && shapeOf(line.endBinding.id)
  if (!startShape && !endShape) return line
  const startAim = startShape ? aimOf(startShape, line.startBinding!) : line.start
  const endAim = endShape ? aimOf(endShape, line.endBinding!) : line.end
  const start = startShape ? attachedEnd(startShape, line.startBinding!, endAim) : { ...line.start }
  const end = endShape ? attachedEnd(endShape, line.endBinding!, startAim) : { ...line.end }
  return { ...line, start, end, curve: carriedCurve(line, start, end) }
}

export function withBinding(
  line: LineShape,
  end: LineEnd,
  target?: string | LineBinding,
): LineShape {
  const { [end]: _was, ...rest } = line
  if (!target) return rest
  return { ...rest, [end]: typeof target === 'string' ? { id: target } : { ...target } }
}

export function detachUnless(line: LineShape, keep: (id: string) => boolean): LineShape {
  let result = line
  for (const end of ENDS) {
    const binding: LineBinding | undefined = result[end]
    if (binding && !keep(binding.id)) result = withBinding(result, end)
  }
  return result
}

export function remapBindings(line: LineShape, ids: ReadonlyMap<string, string>): LineShape {
  let result = { ...line }
  for (const end of ENDS) {
    const binding = line[end]
    const id = binding && ids.get(binding.id)
    if (binding) result = withBinding(result, end, id && { ...binding, id })
  }
  return result
}

function kindOf(shape: BindableShape): string {
  return 'kind' in shape && typeof shape.kind === 'string' ? shape.kind : 'rectangle'
}

function shapeGeometry(shapes: readonly Shape[]): Map<string, Geometry> {
  const geometry = new Map<string, Geometry>()
  for (const shape of shapes) {
    if (!isBindable(shape)) continue
    geometry.set(shape.id, [
      shape.x,
      shape.y,
      shape.width,
      shape.height,
      shape.rotation,
      kindOf(shape),
    ])
  }
  return geometry
}

function sameGeometry(one: Geometry, other: Geometry): boolean {
  return one.every((value, index) => value === other[index])
}

function followShapes(
  lines: readonly LineShape[],
  shapes: readonly Shape[],
  before: ReadonlyMap<string, Geometry>,
): FollowedShapes {
  const geometry = shapeGeometry(shapes)
  const moved = new Set<string>()
  for (const [id, now] of geometry) {
    const was = before.get(id)
    if (!was || !sameGeometry(was, now)) moved.add(id)
  }
  const removed = new Set([...before.keys()].filter((id) => !geometry.has(id)))
  if (!moved.size && !removed.size) return { geometry }

  const byId = new Map<string, RectangleShape>()
  for (const shape of shapes) if (isBindable(shape)) byId.set(shape.id, shape)
  const touches = (line: LineShape, ids: Set<string>) =>
    ENDS.some((end) => {
      const binding = line[end]
      return binding !== undefined && ids.has(binding.id)
    })
  let changed = false
  const next = lines.map((line) => {
    let result = line
    if (touches(result, removed)) result = detachUnless(result, (id) => !removed.has(id))
    if (touches(result, moved)) result = routeLine(result, (id) => byId.get(id))
    if (result !== line) changed = true
    return result
  })
  return changed ? { lines: next, geometry } : { geometry }
}

export function createFollower(): ShapeFollower {
  let known = shapeGeometry([])
  return {
    reset(shapes) {
      known = shapeGeometry(shapes)
    },
    follow(lines, shapes) {
      const followed = followShapes(lines, shapes, known)
      known = followed.geometry
      return followed.lines
    },
  }
}
