import type { Point } from './geometry'
import { edgeScale, localOffset, outlineDistance, outlinePoint, strokeEdgePoint } from './outline'
import { rectangleCenter, rotatePoint } from './rectangle-interactions'
import {
  type FreeDrawShape,
  type LineBinding,
  type LineShape,
  type LineSpot,
  type RectangleShape,
} from './scene'
import { isDiamond, isEllipse, isFreeDraw, isLine, type Shape } from './selection'

export const BIND_DISTANCE = 8
const SPOT_EPSILON = 1e-9

export type BindableShape = Exclude<Shape, LineShape | FreeDrawShape>
export type LineEnd = 'startBinding' | 'endBinding'
export type ShapeLookup = (id: string) => RectangleShape | undefined

const ENDS: readonly LineEnd[] = ['startBinding', 'endBinding']

type Geometry = readonly [number, number, number, number, number, string, number, number]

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

export function bindTargetAt(
  shapes: readonly Shape[],
  point: Point,
  scale: number,
  excluded: readonly string[] = [],
): BindableShape | undefined {
  const reach = BIND_DISTANCE / scale
  for (let index = shapes.length - 1; index >= 0; index--) {
    const shape = shapes[index]!
    if (!isBindable(shape) || excluded.includes(shape.id)) continue
    if (outlineDistance(shape, point) <= reach) return shape
  }
  return undefined
}

function spotOf(binding: LineBinding | undefined): LineSpot | undefined {
  const at: unknown = binding?.at
  if (!Array.isArray(at) || at.length !== 2) return undefined
  const x: unknown = at[0]
  const y: unknown = at[1]
  return isFraction(x) && isFraction(y) ? [x, y] : undefined
}

function isFraction(value: unknown): value is number {
  return typeof value === 'number' && value >= -SPOT_EPSILON && value <= 1 + SPOT_EPSILON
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

function isOutlineSpot(shape: RectangleShape, spot: LineSpot): boolean {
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
  return strokeEdgePoint(shape, spot ? spotPlace(shape, spot) : aim, (shape.strokeWidth ?? 2) / 2)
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

function borderReach(shape: RectangleShape, scale: number): number {
  return shape.stroke === null ? 0 : (shape.strokeWidth ?? 2) / 2 / scale
}

function drawnEnd(
  shape: RectangleShape | undefined,
  binding: LineBinding | undefined,
  end: Point,
  aim: Point,
  scale: number,
): Point {
  if (!shape || !binding) return end
  const spot = spotOf(binding)
  if (spot && !isOutlineSpot(shape, spot)) return end
  const toward = spot ? spotPlace(shape, spot) : aim
  const saved = strokeEdgePoint(shape, toward, (shape.strokeWidth ?? 2) / 2)
  const drawn = strokeEdgePoint(shape, toward, borderReach(shape, scale))
  return { x: end.x + drawn.x - saved.x, y: end.y + drawn.y - saved.y }
}

export function drawnLine(line: LineShape, shapeOf: ShapeLookup, scale: number): LineShape {
  if (!line.startBinding && !line.endBinding) return line
  const startShape = line.startBinding && shapeOf(line.startBinding.id)
  const endShape = line.endBinding && shapeOf(line.endBinding.id)
  if (!startShape && !endShape) return line
  const startAim = startShape ? aimOf(startShape, line.startBinding!) : line.start
  const endAim = endShape ? aimOf(endShape, line.endBinding!) : line.end
  const start = drawnEnd(startShape, line.startBinding, line.start, endAim, scale)
  const end = drawnEnd(endShape, line.endBinding, line.end, startAim, scale)
  if (
    start.x === line.start.x &&
    start.y === line.start.y &&
    end.x === line.end.x &&
    end.y === line.end.y
  )
    return line
  return { ...line, start, end }
}

export function withBinding(line: LineShape, end: LineEnd, target?: LineBinding): LineShape {
  const { [end]: _was, ...rest } = line
  return target ? { ...rest, [end]: { ...target } } : rest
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
    if (!binding) continue
    const id = ids.get(binding.id)
    result = withBinding(result, end, id === undefined ? undefined : { ...binding, id })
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
      shape.cornerRadius,
      shape.strokeWidth ?? 2,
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
