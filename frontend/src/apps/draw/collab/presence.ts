import type { Point } from '../canvas/geometry'

export const MAX_SHARED_SHAPES = 50

export interface DrawPosition {
  pointer?: Point
  selection?: string[]
}

function pointOf(value: unknown): Point | null {
  if (!value || typeof value !== 'object' || !('x' in value) || !('y' in value)) return null
  const { x, y } = value
  if (typeof x !== 'number' || typeof y !== 'number') return null
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { x, y }
}

function idsOf(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  return value.filter((id): id is string => typeof id === 'string').slice(0, MAX_SHARED_SHAPES)
}

export function drawPosition(raw: unknown): DrawPosition | null {
  if (!raw || typeof raw !== 'object') return null
  const pointer = 'pointer' in raw ? pointOf(raw.pointer) : null
  const selection = 'selection' in raw ? idsOf(raw.selection) : null
  if (!pointer && !selection?.length) return null
  const position: DrawPosition = {}
  if (pointer) position.pointer = pointer
  if (selection?.length) position.selection = selection
  return position
}
