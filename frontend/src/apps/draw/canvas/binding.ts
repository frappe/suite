import type { Point } from './geometry'
import { containsPoint, rectangleCenter, rotatePoint } from './rectangle-interactions'
import type { FreeDrawShape, LineBinding, LineShape, RectangleShape } from './scene'
import { isDiamond, isEllipse, isFreeDraw, isLine, type Shape } from './selection'

export const BIND_DISTANCE = 8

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

export function bindTargetAt(
  shapes: readonly Shape[],
  point: Point,
  scale: number,
  excluded?: string,
): BindableShape | undefined {
  const reach = BIND_DISTANCE / scale
  for (let index = shapes.length - 1; index >= 0; index--) {
    const shape = shapes[index]!
    if (!isBindable(shape) || shape.id === excluded) continue
    if (outlineDistance(shape, point) <= reach) return shape
  }
  return undefined
}

export function outlinePoint(shape: RectangleShape, aim: Point): Point {
  const center = rectangleCenter(shape)
  const offset = localOffset(shape, aim)
  const scale = edgeScale(shape, offset)
  if (scale === undefined) return center
  return rotatePoint(
    { x: center.x + offset.x * scale, y: center.y + offset.y * scale },
    center,
    shape.rotation,
  )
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
  const startAim = startShape ? rectangleCenter(startShape) : line.start
  const endAim = endShape ? rectangleCenter(endShape) : line.end
  const start = startShape ? outlinePoint(startShape, endAim) : { ...line.start }
  const end = endShape ? outlinePoint(endShape, startAim) : { ...line.end }
  return { ...line, start, end, curve: carriedCurve(line, start, end) }
}

export function withBinding(line: LineShape, end: LineEnd, target?: string): LineShape {
  const { [end]: _was, ...rest } = line
  return target ? { ...rest, [end]: { id: target } } : rest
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
    if (binding) result = withBinding(result, end, ids.get(binding.id))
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
