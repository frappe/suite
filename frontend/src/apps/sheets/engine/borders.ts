import { cellId } from '../utils/cells.js'
import type { FormatsEngine } from './formats.js'
import type { MergeEngine } from './merge.js'
import type { Rect } from './types.js'

export const BORDER_STYLES = ['thin', 'medium', 'thick', 'dashed', 'dotted'] as const
export type BorderStyle = (typeof BORDER_STYLES)[number]

export interface Border {
  style: BorderStyle
  color?: string
}

export function borderFrom(style: BorderStyle, color: string): Border {
  return color ? { style, color } : { style }
}

type Side = 'top' | 'bottom' | 'left' | 'right'
export type BorderPreset = 'none' | 'all' | 'outside' | 'inner' | Side

export function isBorderStyle(style: string | undefined): style is BorderStyle {
  return BORDER_STYLES.some((s) => s === style)
}

interface SideKeys {
  side: Side
  key: string
  facing: string
}

const SIDES: readonly SideKeys[] = [
  { side: 'top', key: 'borderTop', facing: 'borderBottom' },
  { side: 'bottom', key: 'borderBottom', facing: 'borderTop' },
  { side: 'left', key: 'borderLeft', facing: 'borderRight' },
  { side: 'right', key: 'borderRight', facing: 'borderLeft' },
]

const NO_BORDERS = { borderTop: null, borderBottom: null, borderLeft: null, borderRight: null }

function isOutline(rect: Rect, box: Rect, side: Side): boolean {
  if (side === 'top') return box.r0 <= rect.r0
  if (side === 'bottom') return box.r1 >= rect.r1
  if (side === 'left') return box.c0 <= rect.c0
  return box.c1 >= rect.c1
}

function beyond({ r0, c0, r1, c1 }: Rect, side: Side): Rect {
  if (side === 'top') return { r0: r0 - 1, r1: r0 - 1, c0, c1 }
  if (side === 'bottom') return { r0: r1 + 1, r1: r1 + 1, c0, c1 }
  if (side === 'left') return { r0, r1, c0: c0 - 1, c1: c0 - 1 }
  return { r0, r1, c0: c1 + 1, c1: c1 + 1 }
}

function runsPast(rect: Rect, box: Rect, neighbour: Rect, side: Side): boolean {
  if (side === 'top' || side === 'bottom')
    return neighbour.c0 < Math.min(rect.c0, box.c0) || neighbour.c1 > Math.max(rect.c1, box.c1)
  return neighbour.r0 < Math.min(rect.r0, box.r0) || neighbour.r1 > Math.max(rect.r1, box.r1)
}

export function drawBorders(
  formats: Pick<FormatsEngine, 'get' | 'set'>,
  merge: Pick<MergeEngine, 'getMasterInfo' | 'resolveId'>,
  sheet: string,
  rect: Rect,
  preset: BorderPreset,
  border: Border,
): void {
  function boxAt(r: number, c: number): Rect {
    const merged = merge.getMasterInfo(merge.resolveId(cellId(r, c), sheet), sheet)
    if (!merged) return { r0: r, c0: c, r1: r, c1: c }
    return {
      r0: merged.r,
      c0: merged.c,
      r1: merged.r + merged.rowSpan - 1,
      c1: merged.c + merged.colSpan - 1,
    }
  }

  function replaceFacing(box: Rect, { side, facing }: SideKeys): void {
    const edge = beyond(box, side)
    if (edge.r0 < 0 || edge.c0 < 0) return
    for (let r = edge.r0; r <= edge.r1; r++) {
      for (let c = edge.c0; c <= edge.c1; c++) {
        const neighbour = boxAt(r, c)
        const id = cellId(neighbour.r0, neighbour.c0)
        if (!formats.get(id, sheet)[facing] || runsPast(rect, box, neighbour, side)) continue
        formats.set(id, { [facing]: border }, sheet)
      }
    }
  }

  for (let r = rect.r0; r <= rect.r1; r++) {
    for (let c = rect.c0; c <= rect.c1; c++) {
      const id = cellId(r, c)
      if (preset === 'none') {
        formats.set(id, NO_BORDERS, sheet)
        continue
      }
      const box = boxAt(r, c)
      const isCovered = box.r0 !== r || box.c0 !== c
      if (isCovered) continue
      for (const keys of SIDES) {
        const place = isOutline(rect, box, keys.side) ? 'outside' : 'inner'
        if (preset !== 'all' && preset !== keys.side && preset !== place) continue
        formats.set(id, { [keys.key]: border }, sheet)
        replaceFacing(box, keys)
      }
    }
  }
}
