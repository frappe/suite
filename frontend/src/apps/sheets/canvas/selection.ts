import type { Cell, SelectionState, SelMode } from '../core/view-model.js'

export type { Cell, SelMode }

export interface SelRange {
  r0: number
  c0: number
  r1: number
  c1: number
  mode: SelMode
}

export function lineModeOf(
  { r0, c0, r1, c1 }: Omit<SelRange, 'mode'>,
  totalRows: number,
  totalCols: number,
): SelMode {
  const allRows = r0 === 0 && r1 >= totalRows - 1
  const allCols = c0 === 0 && c1 >= totalCols - 1
  if (allRows && allCols) return 'all'
  if (allRows) return 'col'
  return allCols ? 'row' : 'cell'
}

export interface SelectionOptions {
  clamp(r: number, c: number): Cell
  totalRows(): number
  totalCols(): number
  state?: SelectionState
}

export interface Selection {
  anchor: Cell
  head: Cell
  mode: SelMode
  range(): SelRange
  set(range: SelRange): void
  moveTo(r: number, c: number): void
  extendTo(r: number, c: number): void
}

export function createSelection(o: SelectionOptions): Selection {
  const st: SelectionState = o.state ?? {
    anchor: { r: 0, c: 0 },
    head: { r: 0, c: 0 },
    mode: 'cell',
  }
  const s: Selection = {
    get anchor() {
      return st.anchor
    },
    set anchor(v) {
      st.anchor = v
    },
    get head() {
      return st.head
    },
    set head(v) {
      st.head = v
    },
    get mode() {
      return st.mode
    },
    set mode(v) {
      st.mode = v
    },

    range() {
      let r0 = Math.min(s.anchor.r, s.head.r),
        r1 = Math.max(s.anchor.r, s.head.r)
      let c0 = Math.min(s.anchor.c, s.head.c),
        c1 = Math.max(s.anchor.c, s.head.c)
      if (s.mode === 'row' || s.mode === 'all') {
        c0 = 0
        c1 = o.totalCols() - 1
      }
      if (s.mode === 'col' || s.mode === 'all') {
        r0 = 0
        r1 = o.totalRows() - 1
      }
      return { r0, c0, r1, c1, mode: s.mode }
    },

    set({ r0, c0, r1, c1, mode }) {
      s.mode = mode
      s.anchor = o.clamp(r0, c0)
      s.head = o.clamp(r1, c1)
    },

    moveTo(r, c) {
      s.mode = 'cell'
      s.anchor = s.head = o.clamp(r, c)
    },

    extendTo(r, c) {
      s.head = o.clamp(r, c)
    },
  }
  return s
}

export function jumpEdge(
  start: Cell,
  dr: number,
  dc: number,
  hasValue: (r: number, c: number) => boolean,
  maxR: number,
  maxC: number,
): Cell {
  const inside = (r: number, c: number) => r >= 0 && r <= maxR && c >= 0 && c <= maxC
  const nr = Math.max(0, Math.min(maxR, start.r + dr))
  const nc = Math.max(0, Math.min(maxC, start.c + dc))
  if (hasValue(start.r, start.c) && hasValue(nr, nc)) {
    let r = start.r,
      c = start.c
    while (inside(r + dr, c + dc) && hasValue(r + dr, c + dc)) {
      r += dr
      c += dc
    }
    return { r, c }
  }
  let r = start.r + dr,
    c = start.c + dc
  while (inside(r, c)) {
    if (hasValue(r, c)) return { r, c }
    r += dr
    c += dc
  }
  return {
    r: dr > 0 ? maxR : dr < 0 ? 0 : start.r,
    c: dc > 0 ? maxC : dc < 0 ? 0 : start.c,
  }
}
