import type { Cell, SelRange } from '../selection.js'
import type { CellBlock, GridHost } from '../types.js'

export interface FillHandleOptions {
  range(): SelRange
  anchor(): Cell
  extendSel(r: number, c: number): void
  reveal(r: number, c: number): void
  render(): void
  hasValue(r: number, c: number): boolean
  totalRows(): number
  totalCols(): number
  onFill: GridHost['onFill']
}

export interface FillHandle {
  start(x: number, y: number): void
  active(): boolean
  target(): CellBlock | null
  move(x: number, y: number, over: { r: number; c: number } | null): void
  end(withModifier: boolean): void
  fillDown(withModifier: boolean): void
}

const DRAG_THRESHOLD = 4

export function autoFillDownExtent(
  src: CellBlock,
  hasValue: (r: number, c: number) => boolean,
  totalRows: number,
  totalCols: number,
): number {
  const filled = (r: number, c: number): boolean =>
    r >= 0 && r < totalRows && c >= 0 && c < totalCols && hasValue(r, c)
  let guide: number | null = null
  if (filled(src.r1 + 1, src.c0 - 1)) guide = src.c0 - 1
  else if (filled(src.r1 + 1, src.c1 + 1)) guide = src.c1 + 1
  if (guide === null) return src.r1
  let r = src.r1 + 1
  while (r < totalRows && filled(r, guide)) r++
  return r - 1
}

const blockOf = ({ r0, c0, r1, c1 }: CellBlock): CellBlock => ({ r0, c0, r1, c1 })

const sameBlock = (a: CellBlock, b: CellBlock): boolean =>
  a.r0 === b.r0 && a.c0 === b.c0 && a.r1 === b.r1 && a.c1 === b.c1

export function createFillHandle(o: FillHandleOptions): FillHandle {
  let drag: {
    src: CellBlock
    startX: number
    startY: number
    moved: boolean
    head: Cell | null
  } | null = null

  function target(): CellBlock | null {
    if (!drag?.head) return null
    const a = o.anchor(),
      h = drag.head
    const block = {
      r0: Math.min(a.r, h.r),
      c0: Math.min(a.c, h.c),
      r1: Math.max(a.r, h.r),
      c1: Math.max(a.c, h.c),
    }
    const { mode, r0, c0, r1, c1 } = o.range()
    if (mode === 'row' || mode === 'all') Object.assign(block, { c0, c1 })
    if (mode === 'col' || mode === 'all') Object.assign(block, { r0, r1 })
    return sameBlock(block, drag.src) ? null : block
  }

  return {
    start(x, y) {
      drag = { src: blockOf(o.range()), startX: x, startY: y, moved: false, head: null }
    },
    active: () => drag !== null,
    target,
    move(x, y, over) {
      if (!drag) return
      if (!drag.moved) {
        if (Math.hypot(x - drag.startX, y - drag.startY) < DRAG_THRESHOLD) return
        drag.moved = true
      }
      if (!over) return
      drag.head = over
      o.reveal(over.r, over.c)
      o.render()
    },
    end(withModifier) {
      if (!drag) return
      const { src, head } = drag
      const dest = target()
      drag = null
      if (!dest || !head) return
      o.extendSel(head.r, head.c)
      o.onFill?.(src, o.range(), { withModifier })
    },
    fillDown(withModifier) {
      const src = o.range()
      const end = autoFillDownExtent(src, o.hasValue, o.totalRows(), o.totalCols())
      if (end > src.r1) o.onFill?.(blockOf(src), { ...src, r1: end }, { withModifier })
    },
  }
}
