import type { CanvasView } from '../canvas/drawingDocument'
import type { Point } from '../canvas/geometry'

export const MAX_SHARED_SHAPES = 50
export const MAX_DRAFT_POINTS = 60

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
  strokeWidth?: number
}

export type PeerDraft = PeerBoxDraft | PeerLineDraft | PeerFreedrawDraft

export interface DrawPosition {
  pointer?: Point
  selection?: string[]
  draft?: PeerDraft
  view?: CanvasView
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

function samplePoints(points: readonly Point[], max: number): Point[] {
  if (points.length <= max) return points.map(roundPoint)
  const sampled: Point[] = []
  const last = points.length - 1
  for (let i = 0; i < max; i += 1) {
    const index = Math.round((i * last) / (max - 1))
    sampled.push(roundPoint(points[index]!))
  }
  return sampled
}

export function compactDraft(draft: PeerDraft): PeerDraft {
  switch (draft.kind) {
    case 'line':
    case 'arrow':
      return {
        kind: draft.kind,
        start: roundPoint(draft.start),
        end: roundPoint(draft.end),
      }
    case 'freedraw': {
      const compact: PeerFreedrawDraft = {
        kind: 'freedraw',
        points: samplePoints(draft.points, MAX_DRAFT_POINTS),
      }
      if (draft.strokeWidth !== undefined && Number.isFinite(draft.strokeWidth)) {
        compact.strokeWidth = roundTenth(draft.strokeWidth)
      }
      return compact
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

function draftOf(raw: unknown): PeerDraft | null {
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
  if (kind === 'freedraw') {
    const rawPoints = 'points' in raw ? raw.points : null
    if (!Array.isArray(rawPoints)) return null
    const points = rawPoints
      .slice(0, MAX_DRAFT_POINTS)
      .map(pointOf)
      .filter((point): point is Point => point !== null)
    if (!points.length) return null
    const draft: PeerDraft = { kind, points }
    const strokeWidth = 'strokeWidth' in raw ? finiteNumber(raw.strokeWidth) : null
    if (strokeWidth !== null && strokeWidth > 0) draft.strokeWidth = strokeWidth
    return draft
  }
  return null
}

export function drawPosition(raw: unknown): DrawPosition | null {
  if (!raw || typeof raw !== 'object') return null
  const pointer = 'pointer' in raw ? pointOf(raw.pointer) : null
  const selection = 'selection' in raw ? idsOf(raw.selection) : null
  const draft = 'draft' in raw ? draftOf(raw.draft) : null
  const view = 'view' in raw ? viewOf(raw.view) : null
  if (!pointer && !selection?.length && !draft && !view) return null
  const position: DrawPosition = {}
  if (pointer) position.pointer = pointer
  if (selection?.length) position.selection = selection
  if (draft) position.draft = draft
  if (view) position.view = view
  return position
}
