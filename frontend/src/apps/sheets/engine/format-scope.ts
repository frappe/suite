import type { Rect } from './types.js'

export type FormatScope =
  | { kind: 'cells' }
  | { kind: 'cols'; cols: number[] }
  | { kind: 'rows'; rows: number[] }

export function formatScope(
  rect: Rect | null | undefined,
  totalRows: number,
  totalCols: number,
): FormatScope {
  if (!rect) return { kind: 'cells' }
  const { r0, c0, r1, c1 } = rect
  const fullCols = r0 === 0 && r1 >= totalRows - 1
  const fullRows = c0 === 0 && c1 >= totalCols - 1
  if (fullCols) return { kind: 'cols', cols: _range(c0, c1) }
  if (fullRows) return { kind: 'rows', rows: _range(r0, r1) }
  return { kind: 'cells' }
}

function _range(a: number, b: number): number[] {
  const out: number[] = []
  for (let i = a; i <= b; i++) out.push(i)
  return out
}
