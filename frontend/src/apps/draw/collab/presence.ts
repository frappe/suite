import type { CanvasView } from '../canvas/drawingDocument'
import type { Point } from '../canvas/geometry'

export const MAX_SHARED_SHAPES = 50

const MAX_DRAFT_POINTS = 96
const MAX_LASER_POINTS = 96
const PRESENCE_BYTES_LESS_ROOM_FOR_STATUS = 1840
const MIN_DRAFT_POINTS = 8
const MIN_LASER_POINTS = 4
const MAX_HEARD_POINTS = 256
const MAX_STROKE_POINTS = 100_000
const MAX_ID_LENGTH = 64
const MAX_COLOUR_LENGTH = 64
const STROKE_STYLES = ['solid', 'dashed', 'dotted'] as const

export interface PeerBoxDraft {
  kind: 'rectangle' | 'ellipse' | 'diamond'
  x: number
  y: number
  width: number
  height: number
  cornerRadius?: number
}

export interface PeerLineDraft {
  kind: 'line' | 'arrow'
  start: Point
  end: Point
}

export interface PeerFreedrawDraft {
  kind: 'freedraw'
  points: Point[]
  id?: string
  strokeWidth?: number
  stroke?: string | null
  strokeStyle?: (typeof STROKE_STYLES)[number]
  opacity?: number
  fill?: string
  done?: boolean
}

export interface PeerMoveDraft {
  kind: 'move'
  dx: number
  dy: number
  count: number
  done?: boolean
}

export interface PeerReshapeDraft {
  kind: 'reshape'
  id: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  done?: boolean
}

export type PeerEditDraft = PeerMoveDraft | PeerReshapeDraft

export type PeerDraft = PeerBoxDraft | PeerLineDraft | PeerFreedrawDraft | PeerEditDraft

export interface PeerLaser {
  id: string
  from: number
  points: Point[]
}

export interface LaserSource {
  id: string
  count: number
  recent: Point[]
}

interface FreedrawWire {
  kind: 'freedraw'
  from: number
  tail: number[]
  id?: string
  strokeWidth?: number
  stroke?: string | null
  strokeStyle?: (typeof STROKE_STYLES)[number]
  opacity?: number
  fill?: string
  done?: 1
}

interface MoveWire {
  kind: 'move'
  dx: number
  dy: number
  count: number
  done?: 1
}

interface ReshapeWire {
  kind: 'reshape'
  id: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  done?: 1
}

type DraftWire = PeerBoxDraft | PeerLineDraft | FreedrawWire | MoveWire | ReshapeWire

interface LaserWire {
  id: string
  from: number
  tail: number[]
}

export interface CursorWire {
  pointer: Point | null
  selection: string[]
  draft?: DraftWire
  view?: CanvasView
  laser?: LaserWire
}

export interface DrawPosition {
  pointer?: Point
  selection?: string[]
  draft?: PeerDraft
  view?: CanvasView
  laser?: PeerLaser
}

type HeardFreedraw = PeerFreedrawDraft & { from: number }

interface HeardPosition extends Omit<DrawPosition, 'draft'> {
  draft?: PeerBoxDraft | PeerLineDraft | HeardFreedraw | PeerEditDraft
}

interface OwnPosition {
  pointer?: Point | null
  selection?: readonly string[]
  draft?: PeerDraft | null
  view?: CanvasView | null
  laser?: LaserSource | null
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10
}

function roundPoint(point: Point): Point {
  return { x: roundTenth(point.x), y: roundTenth(point.y) }
}

function pointOf(value: unknown): Point | null {
  if (!value || typeof value !== 'object' || !('x' in value) || !('y' in value)) return null
  const x = finiteNumber(value.x)
  const y = finiteNumber(value.y)
  if (x === null || y === null) return null
  return { x, y }
}

function viewOf(value: unknown): CanvasView | null {
  const point = pointOf(value)
  if (!point || !value || typeof value !== 'object' || !('scale' in value)) return null
  const { scale } = value
  if (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0) return null
  return { ...point, scale }
}

function idsOf(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  return value.filter((id): id is string => typeof id === 'string').slice(0, MAX_SHARED_SHAPES)
}

function idOf(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH
    ? value
    : null
}

function indexOf(value: unknown): number | null {
  return Number.isSafeInteger(value) && typeof value === 'number' && value >= 0 ? value : null
}

function flatTail(points: readonly Point[]): number[] {
  return points.flatMap((point) => [roundTenth(point.x), roundTenth(point.y)])
}

function tailOf(raw: unknown): Point[] | null {
  if (!raw || typeof raw !== 'object') return null
  if ('tail' in raw && Array.isArray(raw.tail)) {
    const numbers = raw.tail.slice(0, MAX_HEARD_POINTS * 2)
    const points: Point[] = []
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      const x = finiteNumber(numbers[i])
      const y = finiteNumber(numbers[i + 1])
      if (x === null || y === null) return null
      points.push({ x, y })
    }
    return points
  }
  if ('points' in raw && Array.isArray(raw.points)) {
    return raw.points
      .slice(0, MAX_HEARD_POINTS)
      .map(pointOf)
      .filter((point): point is Point => point !== null)
  }
  return null
}

function freedrawWire(draft: PeerFreedrawDraft, tailPoints: number): FreedrawWire {
  const from = Math.max(0, draft.points.length - tailPoints)
  const wire: FreedrawWire = {
    kind: 'freedraw',
    from,
    tail: flatTail(draft.points.slice(from)),
  }
  if (draft.id) wire.id = draft.id
  if (draft.strokeWidth !== undefined && Number.isFinite(draft.strokeWidth)) {
    wire.strokeWidth = roundTenth(draft.strokeWidth)
  }
  if (draft.stroke === null) wire.stroke = null
  else if (draft.stroke && draft.stroke.length <= MAX_COLOUR_LENGTH) wire.stroke = draft.stroke
  if (draft.strokeStyle && draft.strokeStyle !== 'solid') wire.strokeStyle = draft.strokeStyle
  if (draft.opacity !== undefined && Number.isFinite(draft.opacity) && draft.opacity !== 1) {
    wire.opacity = Math.round(draft.opacity * 100) / 100
  }
  if (draft.fill && draft.fill.length <= MAX_COLOUR_LENGTH) wire.fill = draft.fill
  if (draft.done) wire.done = 1
  return wire
}

function compactDraft(draft: PeerDraft, tailPoints: number): DraftWire {
  switch (draft.kind) {
    case 'line':
    case 'arrow':
      return {
        kind: draft.kind,
        start: roundPoint(draft.start),
        end: roundPoint(draft.end),
      }
    case 'freedraw':
      return freedrawWire(draft, tailPoints)
    case 'move': {
      const wire: MoveWire = {
        kind: 'move',
        dx: roundTenth(draft.dx),
        dy: roundTenth(draft.dy),
        count: draft.count,
      }
      if (draft.done) wire.done = 1
      return wire
    }
    case 'reshape': {
      const wire: ReshapeWire = {
        kind: 'reshape',
        id: draft.id,
        x: roundTenth(draft.x),
        y: roundTenth(draft.y),
        width: roundTenth(draft.width),
        height: roundTenth(draft.height),
        rotation: roundTenth(draft.rotation),
      }
      if (draft.done) wire.done = 1
      return wire
    }
    case 'rectangle':
    case 'ellipse':
    case 'diamond': {
      const compact: PeerBoxDraft = {
        kind: draft.kind,
        x: roundTenth(draft.x),
        y: roundTenth(draft.y),
        width: roundTenth(draft.width),
        height: roundTenth(draft.height),
      }
      if (
        draft.cornerRadius !== undefined &&
        Number.isFinite(draft.cornerRadius) &&
        draft.cornerRadius > 0
      ) {
        compact.cornerRadius = roundTenth(draft.cornerRadius)
      }
      return compact
    }
  }
}

export function startLaser(id: string): LaserSource {
  return { id, count: 0, recent: [] }
}

export function moveLaser(laser: LaserSource, point: Point): LaserSource {
  const recent = [...laser.recent, point].slice(-MAX_LASER_POINTS)
  return { id: laser.id, count: laser.count + 1, recent }
}

function laserWire(laser: LaserSource, tailPoints: number): LaserWire {
  const recent = laser.recent.slice(-tailPoints)
  return { id: laser.id, from: laser.count - recent.length, tail: flatTail(recent) }
}

function bytesOf(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}

export function presenceCursor(own: OwnPosition): CursorWire | null {
  const { pointer, draft, view, laser } = own
  let selection = (own.selection ?? []).slice(0, MAX_SHARED_SHAPES)
  if (!pointer && !selection.length && !draft && !view && !laser) return null
  let draftPoints = MAX_DRAFT_POINTS
  let laserPoints = MAX_LASER_POINTS
  const build = () => {
    const cursor: CursorWire = { pointer: pointer ?? null, selection }
    if (draft) cursor.draft = compactDraft(draft, draftPoints)
    if (view) cursor.view = view
    if (laser) cursor.laser = laserWire(laser, laserPoints)
    return cursor
  }
  let cursor = build()
  while (bytesOf(cursor) > PRESENCE_BYTES_LESS_ROOM_FOR_STATUS) {
    if (draftPoints > MIN_DRAFT_POINTS) draftPoints = Math.max(MIN_DRAFT_POINTS, draftPoints - 16)
    else if (laserPoints > MIN_LASER_POINTS)
      laserPoints = Math.max(MIN_LASER_POINTS, laserPoints - 8)
    else if (selection.length) selection = selection.slice(0, Math.floor(selection.length / 2))
    else break
    cursor = build()
  }
  return cursor
}

function freedrawOf(raw: unknown): HeardFreedraw | null {
  const points = tailOf(raw)
  if (!points?.length || !raw || typeof raw !== 'object') return null
  const from = 'from' in raw ? indexOf(raw.from) : null
  const draft: HeardFreedraw = { kind: 'freedraw', points, from: from ?? 0 }
  const id = 'id' in raw ? idOf(raw.id) : null
  if (id) draft.id = id
  const strokeWidth = 'strokeWidth' in raw ? finiteNumber(raw.strokeWidth) : null
  if (strokeWidth !== null && strokeWidth > 0) draft.strokeWidth = strokeWidth
  if ('stroke' in raw && raw.stroke === null) draft.stroke = null
  else if (
    'stroke' in raw &&
    typeof raw.stroke === 'string' &&
    raw.stroke.length <= MAX_COLOUR_LENGTH
  )
    draft.stroke = raw.stroke
  const strokeStyle = 'strokeStyle' in raw ? raw.strokeStyle : null
  const style = STROKE_STYLES.find((known) => known === strokeStyle)
  if (style) draft.strokeStyle = style
  const opacity = 'opacity' in raw ? finiteNumber(raw.opacity) : null
  if (opacity !== null && opacity >= 0 && opacity <= 1) draft.opacity = opacity
  if ('fill' in raw && typeof raw.fill === 'string' && raw.fill.length <= MAX_COLOUR_LENGTH)
    draft.fill = raw.fill
  if ('done' in raw && (raw.done === 1 || raw.done === true)) draft.done = true
  return draft
}

function draftOf(raw: unknown): HeardPosition['draft'] | null {
  if (!raw || typeof raw !== 'object' || !('kind' in raw)) return null
  const kind = raw.kind
  if (kind === 'rectangle' || kind === 'ellipse' || kind === 'diamond') {
    const x = 'x' in raw ? finiteNumber(raw.x) : null
    const y = 'y' in raw ? finiteNumber(raw.y) : null
    const width = 'width' in raw ? finiteNumber(raw.width) : null
    const height = 'height' in raw ? finiteNumber(raw.height) : null
    if (x === null || y === null || width === null || height === null || width < 0 || height < 0)
      return null
    const draft: PeerDraft = { kind, x, y, width, height }
    const cornerRadius = 'cornerRadius' in raw ? finiteNumber(raw.cornerRadius) : null
    if (cornerRadius !== null && cornerRadius > 0) draft.cornerRadius = cornerRadius
    return draft
  }
  if (kind === 'line' || kind === 'arrow') {
    const start = 'start' in raw ? pointOf(raw.start) : null
    const end = 'end' in raw ? pointOf(raw.end) : null
    if (!start || !end) return null
    return { kind, start, end }
  }
  if (kind === 'freedraw') return freedrawOf(raw)
  if (kind === 'move') return moveOf(raw)
  if (kind === 'reshape') return reshapeOf(raw)
  return null
}

function isDone(raw: unknown): boolean {
  return !!raw && typeof raw === 'object' && 'done' in raw && (raw.done === 1 || raw.done === true)
}

function moveOf(raw: unknown): PeerMoveDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const dx = 'dx' in raw ? finiteNumber(raw.dx) : null
  const dy = 'dy' in raw ? finiteNumber(raw.dy) : null
  const count = 'count' in raw ? indexOf(raw.count) : null
  if (dx === null || dy === null || !count || count > MAX_SHARED_SHAPES) return null
  const draft: PeerMoveDraft = { kind: 'move', dx, dy, count }
  if (isDone(raw)) draft.done = true
  return draft
}

function reshapeOf(raw: unknown): PeerReshapeDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const id = 'id' in raw ? idOf(raw.id) : null
  const x = 'x' in raw ? finiteNumber(raw.x) : null
  const y = 'y' in raw ? finiteNumber(raw.y) : null
  const width = 'width' in raw ? finiteNumber(raw.width) : null
  const height = 'height' in raw ? finiteNumber(raw.height) : null
  const rotation = 'rotation' in raw ? finiteNumber(raw.rotation) : null
  if (!id || x === null || y === null || rotation === null) return null
  if (width === null || height === null || width < 0 || height < 0) return null
  const draft: PeerReshapeDraft = { kind: 'reshape', id, x, y, width, height, rotation }
  if (isDone(raw)) draft.done = true
  return draft
}

function laserOf(raw: unknown): PeerLaser | null {
  if (!raw || typeof raw !== 'object') return null
  const id = 'id' in raw ? idOf(raw.id) : null
  const from = 'from' in raw ? indexOf(raw.from) : null
  const points = tailOf(raw)
  if (!id || from === null || !points?.length) return null
  return { id, from, points }
}

export function drawPosition(raw: unknown): HeardPosition | null {
  if (!raw || typeof raw !== 'object') return null
  const pointer = 'pointer' in raw ? pointOf(raw.pointer) : null
  const selection = 'selection' in raw ? idsOf(raw.selection) : null
  const draft = 'draft' in raw ? draftOf(raw.draft) : null
  const view = 'view' in raw ? viewOf(raw.view) : null
  const laser = 'laser' in raw ? laserOf(raw.laser) : null
  if (!pointer && !selection?.length && !draft && !view && !laser) return null
  const position: HeardPosition = {}
  if (pointer) position.pointer = pointer
  if (selection?.length) position.selection = selection
  if (draft) position.draft = draft
  if (view) position.view = view
  if (laser) position.laser = laser
  return position
}

interface Assembled {
  id: string
  head: Point[]
  from: number
  points: Point[]
}

function assemble(previous: Assembled | undefined, heard: HeardFreedraw, id: string): Assembled {
  const { from, points: tail } = heard
  if (previous?.id !== id) return { id, head: [], from, points: tail }
  const end = previous.from + previous.points.length
  if (from > end) return { id, head: [...previous.head, ...previous.points], from, points: tail }
  const skipped = Math.max(0, previous.from - from)
  const kept = previous.points.slice(0, Math.max(0, from - previous.from))
  const points = kept.concat(tail.slice(skipped))
  if (previous.head.length + points.length > MAX_STROKE_POINTS) return previous
  return { id, head: previous.head, from: previous.from, points }
}

function wholeStroke(assembled: Assembled): Point[] {
  return assembled.head.length ? assembled.head.concat(assembled.points) : assembled.points
}

interface PeerPath {
  raw: unknown
  position: DrawPosition | null
  stroke?: Assembled
}

export class PeerPaths {
  private readonly byPid = new Map<number, PeerPath>()

  read(pid: number, raw: unknown): DrawPosition | null {
    const previous = this.byPid.get(pid)
    if (previous && previous.raw === raw) return previous.position
    const heard = drawPosition(raw)
    if (!heard) {
      this.byPid.set(pid, { raw, position: null })
      return null
    }
    const { draft: heardDraft, ...rest } = heard
    const position: DrawPosition = rest
    const next: PeerPath = { raw, position }
    if (heardDraft?.kind === 'freedraw') {
      const { from: _from, ...draft } = heardDraft
      if (draft.id) {
        next.stroke = assemble(previous?.stroke, heardDraft, draft.id)
        draft.points = wholeStroke(next.stroke)
      }
      position.draft = draft
    } else if (heardDraft) {
      position.draft = heardDraft
    }
    this.byPid.set(pid, next)
    return position
  }

  keep(pids: ReadonlySet<number>) {
    for (const pid of this.byPid.keys()) {
      if (!pids.has(pid)) this.byPid.delete(pid)
    }
  }
}
