import type { RowHeightChange } from './types.js'

export interface RowSizes {
  readonly rowH: Readonly<{ [row: number]: number }>
  readonly manualRows: ReadonlySet<number>
  rowHeight(r: number): number
}

export function planRowRefit(
  rows: Iterable<number>,
  measured: ReadonlyMap<number, { height: number; tall: boolean }>,
  view: RowSizes,
  defaultHeight: number,
): RowHeightChange | null {
  const before: { [row: number]: number } = {}
  const after: { [row: number]: number } = {}
  let changed = false
  for (const r of rows) {
    if (view.manualRows.has(r)) continue
    const m = measured.get(r)
    if (!(r in view.rowH) && !m?.tall) continue
    const height = m?.height ?? defaultHeight
    if (height === view.rowHeight(r)) continue
    before[r] = view.rowHeight(r)
    after[r] = height
    changed = true
  }
  return changed ? { before, after } : null
}
