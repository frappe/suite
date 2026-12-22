import type { Point } from './geometry'

export type RectangleShape = {
  id: string
  groupId?: string
  order?: number
  x: number
  y: number
  width: number
  height: number
  rotation: number
  cornerRadius: number
  label?: string
  labelFontSize?: number
  labelFontFamily?: TextFontFamily
  labelFill?: string
  labelFontWeight?: TextFontWeight
  labelFontStyle?: 'normal' | 'italic'
  labelTextDecoration?: 'none' | 'underline' | 'line-through'
  labelTextAlign?: TextAlign
  stroke?: string | null
  fill?: string
  strokeWidth?: number
  strokeStyle?: 'solid' | 'dashed' | 'dotted'
  opacity?: number
  link?: string
}

export type EllipseShape = RectangleShape & {
  kind: 'ellipse'
}

export type DiamondShape = RectangleShape & {
  kind: 'diamond'
}

export type LineSpot = [number, number]

export type LineBinding = { id: string; at?: LineSpot }

export type LineShape = {
  id: string
  groupId?: string
  order?: number
  kind: 'line' | 'arrow'
  start: Point
  end: Point
  curve?: Point | number
  startBinding?: LineBinding
  endBinding?: LineBinding
  stroke?: string | null
  arrowHeadFill?: string
  strokeWidth?: number
  strokeStyle?: 'solid' | 'dashed' | 'dotted'
  opacity?: number
  link?: string
}

export type TextShape = RectangleShape & {
  kind: 'text'
  text: string
  backgroundColor?: string
  fontSize: number
  wrap: boolean
  fontFamily?: TextFontFamily
  fontWeight?: TextFontWeight
  fontStyle?: 'normal' | 'italic'
  textDecoration?: 'none' | 'underline' | 'line-through'
  textAlign?: TextAlign
}

export type TextFontFamily = 'shantell' | 'inter' | 'georgia' | 'mono'
export type TextFontWeight = 400 | 500 | 600 | 700
export type TextAlign = 'left' | 'center' | 'right' | 'justify'

export type ImageShape = RectangleShape & {
  kind: 'image'
  src: string
  naturalWidth?: number
  naturalHeight?: number
  crop?: { x: number; y: number; width: number; height: number }
}

export type FreeDrawShape = RectangleShape & {
  kind: 'freedraw'
  points: Point[]
  pressures: number[]
  simulatePressure: boolean
}

export const DEFAULT_FREE_DRAW_PRESSURE = 0.5

export function copyFreeDraw(shape: FreeDrawShape): FreeDrawShape {
  return {
    ...shape,
    points: shape.points.map((point) => ({ ...point })),
    pressures: shape.pressures?.slice() ?? shape.points.map(() => DEFAULT_FREE_DRAW_PRESSURE),
  }
}

export function moveFreeDraw(shape: FreeDrawShape, delta: Point): FreeDrawShape {
  return {
    ...shape,
    x: shape.x + delta.x,
    y: shape.y + delta.y,
    points: shape.points.map((point) => ({ x: point.x + delta.x, y: point.y + delta.y })),
  }
}

export function isClosedFreeDraw(shape: Pick<FreeDrawShape, 'points'>): boolean {
  const first = shape.points[0]
  const last = shape.points.at(-1)
  return Boolean(
    shape.points.length > 2 && first && last && first.x === last.x && first.y === last.y,
  )
}

export const LOOP_CLOSE_DISTANCE = 12
const LOOP_OVERSHOOT_REACHES = 4

type StrokePoints = Pick<FreeDrawShape, 'points' | 'pressures'>

export function closedLoop(stroke: StrokePoints, reach: number): StrokePoints | undefined {
  const { points } = stroke
  const first = points[0]
  if (points.length < 3 || !first || reach <= 0) return undefined
  const pressures = points.map((_, index) => stroke.pressures[index] ?? DEFAULT_FREE_DRAW_PRESSURE)
  const last = points.at(-1)!
  if (first.x === last.x && first.y === last.y) return undefined
  if (Math.hypot(last.x - first.x, last.y - first.y) <= reach) {
    return {
      points: [...points.slice(0, -1), { ...first }],
      pressures: [...pressures.slice(0, -1), pressures[0]!],
    }
  }
  const left = points.findIndex(
    (point) => Math.hypot(point.x - first.x, point.y - first.y) > reach * 2,
  )
  if (left < 0) return undefined
  let tail = 0
  for (let index = points.length - 1; index > left; index--) {
    const from = points[index - 1]!
    const to = points[index]!
    if (pointToSegment(first, from, to) <= reach) {
      return {
        points: [...points.slice(0, index), { ...first }],
        pressures: [...pressures.slice(0, index), pressures[0]!],
      }
    }
    tail += Math.hypot(to.x - from.x, to.y - from.y)
    if (tail > reach * LOOP_OVERSHOOT_REACHES) return undefined
  }
  return undefined
}

function pointToSegment(point: Point, from: Point, to: Point): number {
  const span = { x: to.x - from.x, y: to.y - from.y }
  const length = span.x * span.x + span.y * span.y
  const along = length
    ? Math.max(0, Math.min(1, ((point.x - from.x) * span.x + (point.y - from.y) * span.y) / length))
    : 0
  return Math.hypot(point.x - from.x - along * span.x, point.y - from.y - along * span.y)
}

export interface StrokeLook {
  stroke?: string | null
  strokeWidth?: number
  strokeStyle?: 'solid' | 'dashed' | 'dotted'
  opacity?: number
}

export function strokeStyle(
  look: StrokeLook,
  ink: (colour: string | undefined) => string | undefined,
) {
  return {
    stroke: look.stroke === null ? 'none' : (ink(look.stroke) ?? 'var(--draw-ink)'),
    strokeWidth: `${look.strokeWidth ?? 2}px`,
    strokeDasharray:
      look.strokeStyle === 'dashed' ? '8 5' : look.strokeStyle === 'dotted' ? '1 5' : undefined,
    strokeLinecap: look.strokeStyle === 'dotted' ? ('round' as const) : undefined,
    opacity: look.opacity ?? 1,
  }
}

export function freeDrawPath(shape: Pick<FreeDrawShape, 'points'>): string {
  if (!shape.points.length) return ''
  if (shape.points.length === 1) return `M ${shape.points[0]!.x} ${shape.points[0]!.y} l .01 0`
  let path = `M ${shape.points[0]!.x} ${shape.points[0]!.y}`
  for (let index = 1; index < shape.points.length - 1; index++) {
    const point = shape.points[index]!,
      next = shape.points[index + 1]!
    path += ` Q ${point.x} ${point.y} ${(point.x + next.x) / 2} ${(point.y + next.y) / 2}`
  }
  const last = shape.points.at(-1)!
  return isClosedFreeDraw(shape) ? `${path} Z` : `${path} L ${last.x} ${last.y}`
}

export function rectangleFromPoints(
  start: Point,
  end: Point,
  id: string,
  constrainProportions = false,
): RectangleShape {
  const constrainedEnd = constrainProportions ? squareEndPoint(start, end) : end
  return {
    id,
    x: Math.min(start.x, constrainedEnd.x),
    y: Math.min(start.y, constrainedEnd.y),
    width: Math.abs(constrainedEnd.x - start.x),
    height: Math.abs(constrainedEnd.y - start.y),
    rotation: 0,
    cornerRadius: 8,
  }
}

export function ellipseFromPoints(
  start: Point,
  end: Point,
  id: string,
  constrainProportions = false,
): EllipseShape {
  return { ...rectangleFromPoints(start, end, id, constrainProportions), kind: 'ellipse' }
}

export function diamondFromPoints(
  start: Point,
  end: Point,
  id: string,
  constrainProportions = false,
): DiamondShape {
  return { ...rectangleFromPoints(start, end, id, constrainProportions), kind: 'diamond' }
}

export type DiamondCorner = { vertex: Point; entry: Point; exit: Point }

export function diamondCorners(shape: RectangleShape): DiamondCorner[] {
  const center = { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 }
  const vertices = [
    { x: center.x, y: shape.y },
    { x: shape.x + shape.width, y: center.y },
    { x: center.x, y: shape.y + shape.height },
    { x: shape.x, y: center.y },
  ]
  const edgeLength = Math.hypot(shape.width / 2, shape.height / 2)
  if (!edgeLength) return []
  const offset = Math.min(Math.max(0, shape.cornerRadius), edgeLength / 2) / edgeLength
  return vertices.map((vertex, index) => {
    const previous = vertices[(index + vertices.length - 1) % vertices.length]!
    const next = vertices[(index + 1) % vertices.length]!
    return {
      vertex,
      entry: {
        x: vertex.x + (previous.x - vertex.x) * offset,
        y: vertex.y + (previous.y - vertex.y) * offset,
      },
      exit: {
        x: vertex.x + (next.x - vertex.x) * offset,
        y: vertex.y + (next.y - vertex.y) * offset,
      },
    }
  })
}

export function diamondPath(shape: RectangleShape): string {
  const corners = diamondCorners(shape)
  if (!corners.length) return `M ${shape.x + shape.width / 2} ${shape.y + shape.height / 2}`
  return (
    corners
      .map((corner, index) => {
        const next = corners[(index + 1) % corners.length]!
        return `${index === 0 ? 'M' : 'L'} ${corner.entry.x} ${corner.entry.y} Q ${corner.vertex.x} ${corner.vertex.y} ${corner.exit.x} ${corner.exit.y} L ${next.entry.x} ${next.entry.y}`
      })
      .join(' ') + ' Z'
  )
}

export function lineFromPoints(
  start: Point,
  end: Point,
  id: string,
  constrainAngle = false,
  kind: LineShape['kind'] = 'line',
): LineShape {
  const constrainedEnd = constrainAngle ? angleConstrainedEndPoint(start, end) : end
  return { id, kind, start: { ...start }, end: { ...constrainedEnd } }
}

export function lineControlPoint(line: LineShape): Point {
  const midpoint = { x: (line.start.x + line.end.x) / 2, y: (line.start.y + line.end.y) / 2 }
  if (typeof line.curve === 'object' && line.curve) return { ...line.curve }
  const delta = { x: line.end.x - line.start.x, y: line.end.y - line.start.y }
  const length = Math.hypot(delta.x, delta.y)
  if (!length) return midpoint
  const curve = line.curve ?? 0
  return { x: midpoint.x - (delta.y / length) * curve, y: midpoint.y + (delta.x / length) * curve }
}

export function linePath(line: LineShape): string {
  const control = lineControlPoint(line)
  return `M ${line.start.x} ${line.start.y} Q ${control.x} ${control.y} ${line.end.x} ${line.end.y}`
}

export function linePointAt(line: LineShape, t: number): Point {
  const control = lineControlPoint(line)
  const inverse = 1 - t
  return {
    x: inverse * inverse * line.start.x + 2 * inverse * t * control.x + t * t * line.end.x,
    y: inverse * inverse * line.start.y + 2 * inverse * t * control.y + t * t * line.end.y,
  }
}

export const ANGLE_STEP = 15

export function lineExtremes(line: LineShape): Point[] {
  const control = lineControlPoint(line)
  const turns = (['x', 'y'] as const).flatMap((axis) => {
    const bend = line.start[axis] - 2 * control[axis] + line.end[axis]
    if (!bend) return []
    const t = (line.start[axis] - control[axis]) / bend
    return t > 0 && t < 1 ? [linePointAt(line, t)] : []
  })
  return [line.start, line.end, ...turns]
}

export function squareEndPoint(start: Point, end: Point): Point {
  const deltaX = end.x - start.x
  const deltaY = end.y - start.y
  const size = Math.max(Math.abs(deltaX), Math.abs(deltaY))
  return {
    x: start.x + Math.sign(deltaX || 1) * size,
    y: start.y + Math.sign(deltaY || 1) * size,
  }
}

function angleConstrainedEndPoint(start: Point, end: Point): Point {
  const deltaX = end.x - start.x
  const deltaY = end.y - start.y
  const length = Math.hypot(deltaX, deltaY)
  if (length === 0) return end
  const angle = Math.round((Math.atan2(deltaY, deltaX) * 180) / Math.PI / ANGLE_STEP) * ANGLE_STEP
  const radians = (angle * Math.PI) / 180
  return { x: start.x + length * Math.cos(radians), y: start.y + length * Math.sin(radians) }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function definedKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value).filter((key) => value[key] !== undefined)
}

export function isSameValue(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true
  if (!isRecord(one) || !isRecord(other)) return false
  if (Array.isArray(one) !== Array.isArray(other)) return false
  const keys = definedKeys(one)
  return (
    keys.length === definedKeys(other).length &&
    keys.every((key) => isSameValue(one[key], other[key]))
  )
}

export function createId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return prefix + '-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
