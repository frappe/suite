import type { Point } from './geometry'
import {
  oppositeCorner,
  rectangleCenter,
  rectangleCorners,
  resizeFromCorner,
  resizeFromEdge,
  rotatePoint,
  type Corner,
} from './rectangle-interactions'
import { diamondCorners, squareEndPoint, type RectangleShape } from './scene'
import { isDiamond, isLine, shapeBounds, type Shape } from './selection'

const ALIGNMENT_SNAP_SCREEN_DISTANCE = 6
const MATCH_EPSILON = 1e-6
const OUTLINE_ROUNDS = 12
const OUTLINE_SETTLED = 1e-9

export type Axis = 'x' | 'y'

export type Bounds = {
  left: number
  top: number
  right: number
  bottom: number
  centerX: number
  centerY: number
}

export type AlignmentGuide = {
  axis: Axis
  position: number
  start: number
  end: number
  marks: number[]
}

export type SpacingMarker = {
  axis: Axis
  start: number
  end: number
  cross: number
}

export type SnapAxes = { x: boolean; y: boolean }

export type MoveSnap = {
  delta: Point
  alignmentGuides: AlignmentGuide[]
  spacingMarkers: SpacingMarker[]
}

export type ResizeHandle =
  | 'northwest'
  | 'northeast'
  | 'southeast'
  | 'southwest'
  | 'north'
  | 'east'
  | 'south'
  | 'west'

export type ResizeSnap = {
  point: Point
  alignmentGuides: AlignmentGuide[]
}

export type NewShapeSnap = { start: Point; end: Point }

type AnchorRole = 'edge' | 'center'

type Anchor = { value: number; role: AnchorRole }

type AxisCandidate = {
  delta: number
  distance: number
  priority: number
  markers?: SpacingMarker[]
}

const BOTH_AXES: SnapAxes = { x: true, y: true }

export function visualBounds(shape: RectangleShape): Bounds {
  const corners = outlineExtremes(shape)
  return boundsFrom(
    Math.min(...corners.map((point) => point.x)),
    Math.min(...corners.map((point) => point.y)),
    Math.max(...corners.map((point) => point.x)),
    Math.max(...corners.map((point) => point.y)),
  )
}

function outlineExtremes(shape: RectangleShape): Point[] {
  const corners = isDiamond(shape) ? diamondCorners(shape) : []
  if (!corners.length) return Object.values(rectangleCorners(shape))
  const center = rectangleCenter(shape)
  return corners.flatMap((corner) => {
    const entry = rotatePoint(corner.entry, center, shape.rotation)
    const vertex = rotatePoint(corner.vertex, center, shape.rotation)
    const exit = rotatePoint(corner.exit, center, shape.rotation)
    return [
      entry,
      exit,
      ...curveTurns(entry, vertex, exit, 'x'),
      ...curveTurns(entry, vertex, exit, 'y'),
    ]
  })
}

function curveTurns(from: Point, control: Point, to: Point, axis: Axis): Point[] {
  const bend = from[axis] - 2 * control[axis] + to[axis]
  if (!bend) return []
  const t = (from[axis] - control[axis]) / bend
  if (t <= 0 || t >= 1) return []
  const weights = [(1 - t) ** 2, 2 * (1 - t) * t, t ** 2] as const
  return [
    {
      x: weights[0] * from.x + weights[1] * control.x + weights[2] * to.x,
      y: weights[0] * from.y + weights[1] * control.y + weights[2] * to.y,
    },
  ]
}

function outlineOffset(shape: RectangleShape, toward: Point): Point {
  if (!isDiamond(shape) || shape.rotation !== 0) return { x: 0, y: 0 }
  const outline = visualBounds(shape)
  const center = rectangleCenter(shape)
  return {
    x: toward.x >= center.x ? outline.right - shape.x - shape.width : outline.left - shape.x,
    y: toward.y >= center.y ? outline.bottom - shape.y - shape.height : outline.top - shape.y,
  }
}

function snapOutline(
  raw: Point,
  offsetAt: (point: Point) => Point,
  snap: (point: Point, offset: Point) => ResizeSnap,
): ResizeSnap {
  let offset = offsetAt(raw)
  for (let round = 1; ; round += 1) {
    const snapped = snap(shift(raw, offset), offset)
    const point = shift(snapped.point, offset, -1)
    const next = offsetAt(point)
    if (round >= OUTLINE_ROUNDS || settled(next, offset))
      return { point, alignmentGuides: snapped.alignmentGuides }
    offset = next
  }
}

function shift(point: Point, offset: Point, sign = 1): Point {
  return { x: point.x + sign * offset.x, y: point.y + sign * offset.y }
}

function settled(next: Point, current: Point): boolean {
  return (
    Math.abs(next.x - current.x) <= OUTLINE_SETTLED &&
    Math.abs(next.y - current.y) <= OUTLINE_SETTLED
  )
}

export function boundsFrom(left: number, top: number, right: number, bottom: number): Bounds {
  return { left, top, right, bottom, centerX: (left + right) / 2, centerY: (top + bottom) / 2 }
}

export function shapeSnapBounds(shape: Shape): Bounds | undefined {
  if (!isLine(shape)) return visualBounds(shape)
  const box = shapeBounds(shape)
  return box && boundsFrom(box.x, box.y, box.x + box.width, box.y + box.height)
}

export function unionSnapBounds(shapes: readonly Shape[], delta: Point = { x: 0, y: 0 }) {
  const all = shapes.flatMap((shape) => shapeSnapBounds(shape) ?? [])
  if (!all.length) return undefined
  return boundsFrom(
    Math.min(...all.map((bounds) => bounds.left)) + delta.x,
    Math.min(...all.map((bounds) => bounds.top)) + delta.y,
    Math.max(...all.map((bounds) => bounds.right)) + delta.x,
    Math.max(...all.map((bounds) => bounds.bottom)) + delta.y,
  )
}

export function snapReferences(shapes: readonly Shape[], view: Bounds): Bounds[] {
  return shapes.flatMap((shape) => {
    const bounds = shapeSnapBounds(shape)
    if (!bounds) return []
    const visible =
      bounds.right >= view.left &&
      bounds.left <= view.right &&
      bounds.bottom >= view.top &&
      bounds.top <= view.bottom
    return visible ? [bounds] : []
  })
}

export function snapMove(
  active: Bounds,
  references: Bounds[],
  scale: number,
  axes: SnapAxes = BOTH_AXES,
): MoveSnap {
  const tolerance = ALIGNMENT_SNAP_SCREEN_DISTANCE / scale
  const x = axes.x ? bestAxisCandidate('x', active, references, tolerance, scale) : undefined
  const y = axes.y ? bestAxisCandidate('y', active, references, tolerance, scale) : undefined
  const delta = { x: x?.delta ?? 0, y: y?.delta ?? 0 }
  return {
    delta,
    alignmentGuides: alignmentGuidesAt(translate(active, delta), references),
    spacingMarkers: [...(x?.markers ?? []), ...(y?.markers ?? [])],
  }
}

export function snapPoint(
  point: Point,
  references: Bounds[],
  scale: number,
  centerFrom?: Point,
): ResizeSnap {
  const tolerance = ALIGNMENT_SNAP_SCREEN_DISTANCE / scale
  const x = bestCoordinate('x', point.x, references, tolerance, centerFrom?.x)
  const y = bestCoordinate('y', point.y, references, tolerance, centerFrom?.y)
  const snapped = { x: point.x + (x?.delta ?? 0), y: point.y + (y?.delta ?? 0) }
  return { point: snapped, alignmentGuides: pointGuides(snapped, references) }
}

export function snapScaledCorner(
  corner: Point,
  fixed: Point,
  references: Bounds[],
  scale: number,
  snapCenter = false,
): ResizeSnap {
  const tolerance = ALIGNMENT_SNAP_SCREEN_DISTANCE / scale
  const candidates = (['x', 'y'] as const).flatMap((axis) => {
    const span = corner[axis] - fixed[axis]
    if (Math.abs(span) < MATCH_EPSILON) return []
    const candidate = bestCoordinate(
      axis,
      corner[axis],
      references,
      tolerance,
      snapCenter ? fixed[axis] : undefined,
    )
    if (!candidate) return []
    const factor = (span + candidate.delta) / span
    return factor > 0 ? [{ candidate, factor }] : []
  })
  const best = candidates.reduce<(typeof candidates)[number] | undefined>(
    (current, next) =>
      !current || isBetter(next.candidate.distance, next.candidate.priority, current.candidate)
        ? next
        : current,
    undefined,
  )
  if (!best) return { point: corner, alignmentGuides: pointGuides(corner, references) }
  const point = {
    x: fixed.x + (corner.x - fixed.x) * best.factor,
    y: fixed.y + (corner.y - fixed.y) * best.factor,
  }
  return { point, alignmentGuides: pointGuides(point, references) }
}

export function snapNewShapeCorner(
  start: Point,
  end: Point,
  references: Bounds[],
  scale: number,
  options: { square: boolean; fromCenter: boolean },
): Point {
  const centerFrom = options.fromCenter ? undefined : start
  if (!options.square) return snapPoint(end, references, scale, centerFrom).point
  return snapScaledCorner(squareEndPoint(start, end), start, references, scale, !options.fromCenter)
    .point
}

export function snapNewShape(
  start: Point,
  end: Point,
  references: Bounds[],
  scale: number,
  options: { square: boolean; fromCenter: boolean; shape: RectangleShape },
): NewShapeSnap {
  const drawn = (from: Point, to: Point): RectangleShape => {
    const corner = options.square ? squareEndPoint(from, to) : to
    const origin = options.fromCenter
      ? { x: 2 * from.x - corner.x, y: 2 * from.y - corner.y }
      : from
    return {
      ...options.shape,
      x: Math.min(origin.x, corner.x),
      y: Math.min(origin.y, corner.y),
      width: Math.abs(corner.x - origin.x),
      height: Math.abs(corner.y - origin.y),
      rotation: 0,
    }
  }
  const pinned = {
    x: !options.fromCenter && isAnchor('x', start.x, references),
    y: !options.fromCenter && isAnchor('y', start.y, references),
  }
  let from = start
  let offset = outlineOffset(drawn(from, end), end)
  for (let round = 1; ; round += 1) {
    const fixed = options.fromCenter ? from : shift(from, offset, -1)
    const corner = snapNewShapeCorner(fixed, shift(end, offset), references, scale, options)
    const point = shift(corner, offset, -1)
    const shape = drawn(from, point)
    const back = outlineOffset(shape, from)
    const nextFrom = {
      x: pinned.x ? start.x - back.x : start.x,
      y: pinned.y ? start.y - back.y : start.y,
    }
    const next = outlineOffset(shape, point)
    if (round >= OUTLINE_ROUNDS || (settled(next, offset) && settled(nextFrom, from)))
      return { start: from, end: point }
    offset = next
    from = nextFrom
  }
}

export function snapResize(
  original: RectangleShape,
  handle: ResizeHandle,
  point: Point,
  references: Bounds[],
  scale: number,
  keepProportions: boolean,
): ResizeSnap | undefined {
  const scaled = keepProportions && isCornerHandle(handle)
  if (scaled && original.rotation !== 0)
    return snapTurnedCorner(original, handle, point, references, scale)
  const offsetAt = (target: Point) =>
    outlineOffset(
      isCornerHandle(handle)
        ? resizeFromCorner(original, handle, target, keepProportions)
        : resizeFromEdge(original, handle, target, keepProportions),
      target,
    )
  if (!scaled)
    return snapOutline(point, offsetAt, (target) =>
      snapResizeHandlePoint(target, original, handle, references, scale),
    )
  const fixed = rectangleCorners(original)[oppositeCorner(handle)]
  const corners = Object.values(rectangleCorners(resizeFromCorner(original, handle, point, true)))
  const reach = (point: Point) => Math.hypot(point.x - fixed.x, point.y - fixed.y)
  const corner = corners.reduce((farthest, candidate) =>
    reach(candidate) > reach(farthest) ? candidate : farthest,
  )
  return snapOutline(corner, offsetAt, (target, offset) =>
    snapScaledCorner(target, shift(fixed, offset, -1), references, scale),
  )
}

function snapTurnedCorner(
  original: RectangleShape,
  handle: Corner,
  point: Point,
  references: Bounds[],
  scale: number,
): ResizeSnap {
  const fixed = rectangleCorners(original)[oppositeCorner(handle)]
  const resized = resizeFromCorner(original, handle, point, true)
  const moving = rectangleCorners(resized)[handle]
  const box = visualBounds(resized)
  const far = {
    x: Math.abs(box.left - fixed.x) > Math.abs(box.right - fixed.x) ? box.left : box.right,
    y: Math.abs(box.top - fixed.y) > Math.abs(box.bottom - fixed.y) ? box.top : box.bottom,
  }
  const snapped = snapScaledCorner(far, fixed, references, scale)
  const axis = Math.abs(far.x - fixed.x) >= Math.abs(far.y - fixed.y) ? 'x' : 'y'
  const span = far[axis] - fixed[axis]
  const factor = span ? (snapped.point[axis] - fixed[axis]) / span : 1
  const target = {
    x: fixed.x + (moving.x - fixed.x) * factor,
    y: fixed.y + (moving.y - fixed.y) * factor,
  }
  return {
    point: target,
    alignmentGuides: alignmentGuidesAt(
      visualBounds(resizeFromCorner(original, handle, target, true)),
      references,
    ),
  }
}

export function snapResizeHandlePoint(
  point: Point,
  shape: RectangleShape,
  handle: ResizeHandle,
  references: Bounds[],
  scale: number,
): ResizeSnap {
  if (isCornerHandle(handle)) return snapPoint(point, references, scale)

  const tolerance = ALIGNMENT_SNAP_SCREEN_DISTANCE / scale
  const angle =
    ((shape.rotation + (handle === 'north' || handle === 'south' ? 90 : 0)) * Math.PI) / 180
  const normal = { x: Math.cos(angle), y: Math.sin(angle) }
  const travel = bestEdgeTravel(point, normal, references, tolerance)
  const snapped = travel
    ? { x: point.x + normal.x * travel.delta, y: point.y + normal.y * travel.delta }
    : point
  return {
    point: snapped,
    alignmentGuides: pointGuides(snapped, references, {
      x: Math.abs(normal.x) >= MATCH_EPSILON,
      y: Math.abs(normal.y) >= MATCH_EPSILON,
    }),
  }
}

export function alignmentGuidesAt(
  active: Bounds,
  references: Bounds[],
  lines: Record<Axis, number[]> = {
    x: anchors(active, 'x').map((anchor) => anchor.value),
    y: anchors(active, 'y').map((anchor) => anchor.value),
  },
): AlignmentGuide[] {
  return (['x', 'y'] as const).flatMap((axis) =>
    uniqueValues(lines[axis]).flatMap((position) => {
      const matches = references.flatMap((reference) =>
        anchors(reference, axis)
          .filter((anchor) => same(anchor.value, position))
          .map((anchor) => ({ bounds: reference, role: anchor.role })),
      )
      if (matches.length === 0) return []
      const activeMatches = anchors(active, axis)
        .filter((anchor) => same(anchor.value, position))
        .map((anchor) => ({ bounds: active, role: anchor.role }))
      const spanned = [active, ...matches.map((match) => match.bounds)]
      const across = otherAxis(axis)
      return [
        {
          axis,
          position,
          start: Math.min(...spanned.map((bounds) => minimum(bounds, across))),
          end: Math.max(...spanned.map((bounds) => maximum(bounds, across))),
          marks: uniqueValues(
            [...matches, ...activeMatches].flatMap((match) =>
              markPoints(match.bounds, match.role, axis),
            ),
          ),
        },
      ]
    }),
  )
}

function pointGuides(
  point: Point,
  references: Bounds[],
  axes: SnapAxes = BOTH_AXES,
): AlignmentGuide[] {
  return alignmentGuidesAt(boundsFrom(point.x, point.y, point.x, point.y), references, {
    x: axes.x ? [point.x] : [],
    y: axes.y ? [point.y] : [],
  })
}

function bestAxisCandidate(
  axis: Axis,
  active: Bounds,
  references: Bounds[],
  tolerance: number,
  scale: number,
): AxisCandidate | undefined {
  const alignment = bestAlignmentCandidate(axis, active, references, tolerance)
  const spacing = bestSpacingCandidate(axis, active, references, tolerance, scale)
  if (!alignment) return spacing
  if (!spacing) return alignment
  return alignment.distance <= spacing.distance ? alignment : spacing
}

function bestAlignmentCandidate(
  axis: Axis,
  active: Bounds,
  references: Bounds[],
  tolerance: number,
): AxisCandidate | undefined {
  const activeAnchors = anchors(active, axis)
  let best: AxisCandidate | undefined
  references.forEach((reference) => {
    anchors(reference, axis).forEach((referenceAnchor) => {
      activeAnchors.forEach((activeAnchor) => {
        const delta = referenceAnchor.value - activeAnchor.value
        const priority = alignmentPriority(activeAnchor.role, referenceAnchor.role)
        if (Math.abs(delta) > tolerance || !isBetter(Math.abs(delta), priority, best)) return
        best = { delta, distance: Math.abs(delta), priority }
      })
    })
  })
  return best
}

function bestCoordinate(
  axis: Axis,
  value: number,
  references: Bounds[],
  tolerance: number,
  centerFrom?: number,
): AxisCandidate | undefined {
  let best: AxisCandidate | undefined
  const consider = (delta: number, distance: number, priority: number) => {
    if (distance > tolerance || !isBetter(distance, priority, best)) return
    best = { delta, distance, priority }
  }
  references.forEach((reference) => {
    anchors(reference, axis).forEach((anchor) => {
      const priority = anchor.role === 'center' ? 0 : 1
      consider(anchor.value - value, Math.abs(anchor.value - value), priority)
      if (centerFrom === undefined) return
      const delta = 2 * anchor.value - centerFrom - value
      consider(delta, Math.abs(delta) / 2, priority + 2)
    })
  })
  return best
}

function bestEdgeTravel(
  point: Point,
  normal: Point,
  references: Bounds[],
  tolerance: number,
): AxisCandidate | undefined {
  let best: AxisCandidate | undefined
  ;(['x', 'y'] as const).forEach((axis) => {
    const component = normal[axis]
    if (Math.abs(component) < 0.0001) return
    references.forEach((reference) => {
      anchors(reference, axis).forEach((anchor) => {
        const travel = (anchor.value - point[axis]) / component
        const priority = anchor.role === 'center' ? 0 : 1
        if (Math.abs(travel) > tolerance || !isBetter(Math.abs(travel), priority, best)) return
        best = { delta: travel, distance: Math.abs(travel), priority }
      })
    })
  })
  return best
}

function bestSpacingCandidate(
  axis: Axis,
  active: Bounds,
  references: Bounds[],
  tolerance: number,
  scale: number,
): AxisCandidate | undefined {
  const lane = references
    .filter((reference) => overlapsOnOtherAxis(active, reference, axis))
    .sort((left, right) => minimum(left, axis) - minimum(right, axis))
  let best: AxisCandidate | undefined

  for (let firstIndex = 0; firstIndex < lane.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < lane.length; secondIndex += 1) {
      const first = lane[firstIndex]
      const second = lane[secondIndex]
      if (!first || !second) continue
      const pairGap = minimum(second, axis) - maximum(first, axis)
      if (pairGap < 0 || !isClear(lane, maximum(first, axis), minimum(second, axis), axis)) continue

      const candidates = [
        trailingSpacingCandidate(axis, active, first, second, pairGap, scale),
        leadingSpacingCandidate(axis, active, first, second, pairGap, scale),
        betweenSpacingCandidate(axis, active, first, second, scale),
      ]
      candidates.forEach((candidate) => {
        if (!candidate || candidate.distance > tolerance) return
        if (!isSpacingClear(lane, candidate, axis)) return
        if (isBetter(candidate.distance, candidate.priority, best)) best = candidate
      })
    }
  }

  return best
}

function trailingSpacingCandidate(
  axis: Axis,
  active: Bounds,
  first: Bounds,
  second: Bounds,
  gap: number,
  scale: number,
): AxisCandidate | undefined {
  if (minimum(active, axis) < maximum(second, axis)) return undefined
  const delta = maximum(second, axis) + gap - minimum(active, axis)
  const cross = markerCross(axis, [first, second, active], scale)
  return {
    delta,
    distance: Math.abs(delta),
    priority: 0,
    markers: [
      spacingMarker(axis, maximum(first, axis), minimum(second, axis), cross),
      spacingMarker(axis, maximum(second, axis), minimum(active, axis) + delta, cross),
    ],
  }
}

function leadingSpacingCandidate(
  axis: Axis,
  active: Bounds,
  first: Bounds,
  second: Bounds,
  gap: number,
  scale: number,
): AxisCandidate | undefined {
  if (maximum(active, axis) > minimum(first, axis)) return undefined
  const delta = minimum(first, axis) - gap - maximum(active, axis)
  const cross = markerCross(axis, [active, first, second], scale)
  return {
    delta,
    distance: Math.abs(delta),
    priority: 0,
    markers: [
      spacingMarker(axis, maximum(active, axis) + delta, minimum(first, axis), cross),
      spacingMarker(axis, maximum(first, axis), minimum(second, axis), cross),
    ],
  }
}

function betweenSpacingCandidate(
  axis: Axis,
  active: Bounds,
  first: Bounds,
  second: Bounds,
  scale: number,
): AxisCandidate | undefined {
  if (
    minimum(active, axis) < maximum(first, axis) ||
    maximum(active, axis) > minimum(second, axis)
  ) {
    return undefined
  }
  const available = minimum(second, axis) - maximum(first, axis) - size(active, axis)
  if (available < 0) return undefined
  const delta = maximum(first, axis) + available / 2 - minimum(active, axis)
  const cross = markerCross(axis, [first, active, second], scale)
  return {
    delta,
    distance: Math.abs(delta),
    priority: 0,
    markers: [
      spacingMarker(axis, maximum(first, axis), minimum(active, axis) + delta, cross),
      spacingMarker(axis, maximum(active, axis) + delta, minimum(second, axis), cross),
    ],
  }
}

function isSpacingClear(lane: Bounds[], candidate: AxisCandidate, axis: Axis): boolean {
  return (candidate.markers ?? []).every((marker) =>
    isClear(lane, Math.min(marker.start, marker.end), Math.max(marker.start, marker.end), axis),
  )
}

function isClear(lane: Bounds[], from: number, to: number, axis: Axis): boolean {
  return lane.every(
    (bounds) =>
      maximum(bounds, axis) <= from + MATCH_EPSILON || minimum(bounds, axis) >= to - MATCH_EPSILON,
  )
}

function spacingMarker(axis: Axis, start: number, end: number, cross: number): SpacingMarker {
  return { axis, start, end, cross }
}

function markerCross(axis: Axis, bounds: Bounds[], scale: number): number {
  const offset = 10 / scale
  return axis === 'x'
    ? Math.max(...bounds.map((item) => item.bottom)) + offset
    : Math.max(...bounds.map((item) => item.right)) + offset
}

function overlapsOnOtherAxis(first: Bounds, second: Bounds, axis: Axis): boolean {
  return axis === 'x'
    ? Math.min(first.bottom, second.bottom) >= Math.max(first.top, second.top)
    : Math.min(first.right, second.right) >= Math.max(first.left, second.left)
}

function anchors(bounds: Bounds, axis: Axis): Anchor[] {
  return axis === 'x'
    ? [
        { value: bounds.left, role: 'edge' },
        { value: bounds.centerX, role: 'center' },
        { value: bounds.right, role: 'edge' },
      ]
    : [
        { value: bounds.top, role: 'edge' },
        { value: bounds.centerY, role: 'center' },
        { value: bounds.bottom, role: 'edge' },
      ]
}

function isAnchor(axis: Axis, value: number, references: Bounds[]): boolean {
  return references.some((reference) =>
    anchors(reference, axis).some((anchor) => same(anchor.value, value)),
  )
}

function markPoints(bounds: Bounds, role: AnchorRole, axis: Axis): number[] {
  const across = otherAxis(axis)
  if (role === 'center') return [across === 'x' ? bounds.centerX : bounds.centerY]
  return [minimum(bounds, across), maximum(bounds, across)]
}

function translate(bounds: Bounds, delta: Point): Bounds {
  return boundsFrom(
    bounds.left + delta.x,
    bounds.top + delta.y,
    bounds.right + delta.x,
    bounds.bottom + delta.y,
  )
}

function otherAxis(axis: Axis): Axis {
  return axis === 'x' ? 'y' : 'x'
}

function minimum(bounds: Bounds, axis: Axis): number {
  return axis === 'x' ? bounds.left : bounds.top
}

function maximum(bounds: Bounds, axis: Axis): number {
  return axis === 'x' ? bounds.right : bounds.bottom
}

function size(bounds: Bounds, axis: Axis): number {
  return maximum(bounds, axis) - minimum(bounds, axis)
}

function same(first: number, second: number): boolean {
  return Math.abs(first - second) <= MATCH_EPSILON * Math.max(1, Math.abs(first), Math.abs(second))
}

function uniqueValues(values: number[]): number[] {
  return values.reduce<number[]>(
    (unique, value) => (unique.some((kept) => same(kept, value)) ? unique : [...unique, value]),
    [],
  )
}

function isBetter(distance: number, priority: number, current: AxisCandidate | undefined): boolean {
  if (!current) return true
  return (
    distance < current.distance || (distance === current.distance && priority < current.priority)
  )
}

function alignmentPriority(activeRole: AnchorRole, referenceRole: AnchorRole): number {
  if (activeRole === 'center' && referenceRole === 'center') return 0
  if (activeRole === referenceRole) return 1
  return 2
}

function isCornerHandle(handle: ResizeHandle): handle is Corner {
  return (
    handle === 'northwest' ||
    handle === 'northeast' ||
    handle === 'southeast' ||
    handle === 'southwest'
  )
}
