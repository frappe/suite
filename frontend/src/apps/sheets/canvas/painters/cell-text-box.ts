import type { Geometry } from '../geometry.js'
import type { CellFormat, CellProvider, CondFormat, MergeInfo } from '../types.js'
import { ICON_INSET } from './cell-decorations.js'
import { autoAlign } from './cell-text-style.js'

export interface CellBox {
  x: number
  y: number
  w: number
  h: number
}

export interface CellText {
  fmt: CellFormat
  drawnAlign: string
  isNumber: boolean | undefined
  iconInset: number
  rightInset: number
}

export function cellBox(
  r: number,
  c: number,
  merge: MergeInfo | null | undefined,
  { cw, rh, colX, rowY }: Pick<Geometry, 'cw' | 'rh' | 'colX' | 'rowY'>,
): CellBox {
  const spanC = merge ? merge.colSpan : 1
  const spanR = merge ? merge.rowSpan : 1
  let w = 0
  let h = 0
  for (let sc = 0; sc < spanC; sc++) w += cw(c + sc)
  for (let sr = 0; sr < spanR; sr++) h += rh(r + sr)
  return { x: colX(c), y: rowY(r), w, h }
}

export function cellText(
  id: string,
  s: string,
  style: CellFormat,
  cond: CondFormat | null | undefined,
  cells: Pick<CellProvider, 'isNumber' | 'getRightInset'>,
): CellText {
  const fmt: CellFormat = cond ? { ...style, ...cond } : style
  const isNumber = cells.isNumber?.(id)
  return {
    fmt,
    drawnAlign: fmt.align || autoAlign(s, isNumber),
    isNumber,
    iconInset: cond?.icon ? ICON_INSET : 0,
    rightInset: cells.getRightInset?.(id) || 0,
  }
}
