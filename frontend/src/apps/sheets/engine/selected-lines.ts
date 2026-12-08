import type { SelMode } from '../core/view-model.js'
import type { Rect } from './types.js'

export interface SelectedLines {
  start: number
  count: number
}

export function selectedLines(
  axis: 'row' | 'col',
  sel: (Rect & { mode: SelMode }) | null | undefined,
  target: number,
): SelectedLines {
  if (sel && (sel.mode === axis || sel.mode === 'cell')) {
    const [first, last] = axis === 'row' ? [sel.r0, sel.r1] : [sel.c0, sel.c1]
    if (target >= first && target <= last) return { start: first, count: last - first + 1 }
  }
  return { start: target, count: 1 }
}

export function linesToHide(
  axis: 'row' | 'col',
  sel: (Rect & { mode: SelMode }) | null | undefined,
  target: number,
): number[] {
  const { start, count } = selectedLines(axis, sel, target)
  return Array.from({ length: count }, (_, i) => start + i)
}
