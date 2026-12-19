import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createViewModel } from '../core/view-model.js'
import { COL_HEADER_H, COLORS, OUTLINE_W, ROW_HEADER_W } from './constants.js'
import { createGeometry } from './geometry.js'
import { createMockCtx } from './painters/test-utils.js'
import { createRenderer } from './renderer.js'
import type { SelMode } from './selection.js'

type Box = [number, number, number, number]

const cut = (a: Box, b: Box): Box => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
]

function paint(
  mode: SelMode,
  sel: { r: number; c: number },
  selEnd: { r: number; c: number },
  frozen: { rows?: number; cols?: number } = {},
  hidden: { rows?: number[]; cols?: number[] } = {},
  scroll: { x?: number; y?: number } = {},
) {
  const vm = createViewModel()
  vm.setFreeze(frozen.rows ?? 0, frozen.cols ?? 0)
  vm.setHiddenRows(hidden.rows ?? [])
  vm.setHiddenCols(hidden.cols ?? [])
  vm.scroll.x = scroll.x ?? 0
  vm.scroll.y = scroll.y ?? 0
  const geo = createGeometry(vm)
  const ctx = createMockCtx()
  const W = 900,
    H = 500
  const px = new Map<string, string>()
  const all: Box = [0, 0, W, H]
  let clip: Box = all
  const stack: Box[] = []
  let pending: Box | null = null
  let at: [number, number] = [0, 0]
  let segs: [number, number, number, number][] = []
  const outlines: Box[] = []

  function fill(box: Box, colour: string): void {
    const [x0, y0, x1, y1] = cut(box, clip)
    for (let x = Math.floor(x0); x < Math.ceil(x1); x++)
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        if (Math.min(x + 1, x1) - Math.max(x, x0) < 0.5) continue
        if (Math.min(y + 1, y1) - Math.max(y, y0) < 0.5) continue
        px.set(`${x},${y}`, colour)
      }
  }

  ctx.save.mockImplementation(() => void stack.push(clip))
  ctx.restore.mockImplementation(() => void (clip = stack.pop() ?? all))
  ctx.beginPath.mockImplementation(() => {
    segs = []
    pending = null
  })
  ctx.rect.mockImplementation(
    (x: number, y: number, w: number, h: number) => void (pending = [x, y, x + w, y + h]),
  )
  ctx.clip.mockImplementation(() => {
    if (pending) clip = cut(clip, pending)
  })
  ctx.moveTo.mockImplementation((x: number, y: number) => void (at = [x, y]))
  ctx.lineTo.mockImplementation((x: number, y: number) => {
    segs.push([at[0], at[1], x, y])
    at = [x, y]
  })
  ctx.fill.mockImplementation(() => {
    const xs = segs.flatMap(([x0, , x1]) => [x0, x1])
    const ys = segs.flatMap(([, y0, , y1]) => [y0, y1])
    if (xs.length)
      fill([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], ctx.fillStyle)
  })
  ctx.stroke.mockImplementation(() => {
    const half = ctx.lineWidth / 2
    for (const [x0, y0, x1, y1] of segs) {
      if (x0 === x1)
        fill([x0 - half, Math.min(y0, y1), x0 + half, Math.max(y0, y1)], ctx.strokeStyle)
      else if (y0 === y1)
        fill([Math.min(x0, x1), y0 - half, Math.max(x0, x1), y0 + half], ctx.strokeStyle)
    }
  })
  ctx.fillRect.mockImplementation((x: number, y: number, w: number, h: number) =>
    fill([x, y, x + w, y + h], ctx.fillStyle),
  )
  ctx.strokeRect.mockImplementation((x: number, y: number, w: number, h: number) => {
    if (ctx.strokeStyle !== COLORS.selBorder || ctx.lineWidth !== OUTLINE_W) return
    const half = ctx.lineWidth / 2
    outlines.push([x - half, y - half, x + w + half, y + h + half])
  })
  let scale = 1
  ctx.scale.mockImplementation((k: number) => void (scale = k))
  createRenderer(fromPartial(ctx), geo).render(
    fromPartial({
      cssW: W,
      cssH: H,
      getValue: () => '',
      cells: {},
      sel,
      selEnd,
      selMode: mode,
      freeze: vm.freeze,
      zoom: 1,
      colDrag: null,
      rowDrag: null,
    }),
  )
  const colour = (x: number, y: number) => px.get(`${x},${y}`) ?? ''
  const run = (along: 'x' | 'y', at: number, from: number, to: number): [number, number] => {
    let lo = Infinity,
      hi = -Infinity
    for (let i = from; i < to; i++) {
      const c = along === 'x' ? colour(i, at) : colour(at, i)
      if (c === COLORS.fullHeader || c === COLORS.fullHeaderLine) {
        lo = Math.min(lo, i)
        hi = Math.max(hi, i + 1)
      }
    }
    return [lo, hi]
  }
  return { geo, outline: outlines.at(-1) ?? null, scale, colour, run }
}

describe('a whole column or row selected', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([1, 2])(
    'fills the column header out to the outline edges, borders included (DPR %i)',
    (dpr) => {
      vi.stubGlobal('devicePixelRatio', dpr)
      for (const [c0, c1] of [
        [0, 0],
        [2, 2],
        [1, 3],
      ]) {
        const { outline, scale, run, colour } = paint('col', { r: 0, c: c0 }, { r: 999, c: c1 })
        expect(outline, `cols ${c0}-${c1}`).not.toBeNull()
        const [x0, , x1] = outline!
        for (const edge of [x0, x1]) expect(Number.isInteger(edge * scale)).toBe(true)
        expect(run('x', COL_HEADER_H / 2, 0, 900), `cols ${c0}-${c1}`).toEqual([x0, x1])
        expect(colour(x0, COL_HEADER_H / 2)).toBe(COLORS.fullHeader)
        expect(colour(x1 - 1, COL_HEADER_H / 2)).toBe(COLORS.fullHeader)
        expect(colour(x0, 1)).toBe(COLORS.fullHeader)
        expect(colour(x0, COL_HEADER_H - 1)).toBe(COLORS.fullHeader)
      }
    },
  )

  it.each([1, 2])(
    'fills the row header out to the outline edges, borders included (DPR %i)',
    (dpr) => {
      vi.stubGlobal('devicePixelRatio', dpr)
      for (const [r0, r1] of [
        [0, 0],
        [4, 4],
        [2, 5],
      ]) {
        const { outline, scale, run, colour } = paint('row', { r: r0, c: 0 }, { r: r1, c: 99 })
        expect(outline, `rows ${r0}-${r1}`).not.toBeNull()
        const [, y0, , y1] = outline!
        for (const edge of [y0, y1]) expect(Number.isInteger(edge * scale)).toBe(true)
        expect(run('y', ROW_HEADER_W / 2, 0, 500), `rows ${r0}-${r1}`).toEqual([y0, y1])
        expect(colour(ROW_HEADER_W / 2, y0)).toBe(COLORS.fullHeader)
        expect(colour(ROW_HEADER_W / 2, y1 - 1)).toBe(COLORS.fullHeader)
        expect(colour(1, y0)).toBe(COLORS.fullHeader)
        expect(colour(ROW_HEADER_W - 1, y0)).toBe(COLORS.fullHeader)
      }
    },
  )

  it('keeps the quiet line between selected headers', () => {
    const cols = paint('col', { r: 0, c: 1 }, { r: 999, c: 3 })
    const x = cols.geo.colX(1) + cols.geo.cw(1)
    expect(cols.colour(x, COL_HEADER_H / 2)).toBe(COLORS.fullHeaderLine)
    const rows = paint('row', { r: 2, c: 0 }, { r: 5, c: 99 })
    const y = rows.geo.rowY(2) + rows.geo.rh(2)
    expect(rows.colour(ROW_HEADER_W / 2, y)).toBe(COLORS.fullHeaderLine)
  })

  it('leaves the plain header borders grey outside the selection', () => {
    const { geo, colour } = paint('col', { r: 0, c: 2 }, { r: 999, c: 2 })
    expect(colour(geo.colX(2) - 1, COL_HEADER_H / 2)).toBe(COLORS.headerBg)
    expect(colour(geo.colX(1), COL_HEADER_H / 2)).toBe(COLORS.gridLine)
    expect(colour(geo.colX(3) + 1, COL_HEADER_H / 2)).toBe(COLORS.headerBg)
    expect(colour(geo.colX(4), COL_HEADER_H / 2)).toBe(COLORS.gridLine)
    expect(colour(ROW_HEADER_W, COL_HEADER_H / 2)).toBe(COLORS.gridLine)
  })

  it('lines up next to a frozen pane', () => {
    const cols = paint('col', { r: 0, c: 1 }, { r: 999, c: 1 }, { cols: 1 })
    const [x0, , x1] = cols.outline!
    expect(cols.run('x', COL_HEADER_H / 2, 0, 900)).toEqual([x0, x1])
    const rows = paint('row', { r: 1, c: 0 }, { r: 1, c: 99 }, { rows: 1 })
    const [, y0, , y1] = rows.outline!
    expect(rows.run('y', ROW_HEADER_W / 2, 0, 500)).toEqual([y0, y1])
  })

  it('keeps the hidden-header chevrons at a frozen pane over the selected header', () => {
    const cols = paint('col', { r: 0, c: 2 }, { r: 999, c: 2 }, { cols: 1 }, { cols: [1] })
    const mainX = cols.geo.colX(2)
    expect(cols.colour(mainX + 3, COL_HEADER_H / 2)).toBe(COLORS.fullHeaderMarker)
    expect(cols.colour(mainX - 3, COL_HEADER_H / 2)).toBe(COLORS.headerText)
    const rows = paint('row', { r: 2, c: 0 }, { r: 2, c: 99 }, { rows: 1 }, { rows: [1] })
    const mainY = rows.geo.rowY(2)
    expect(rows.colour(ROW_HEADER_W / 2, mainY + 3)).toBe(COLORS.fullHeaderMarker)
  })

  it('colours a frozen chevron by the header it sits on, not a selection scrolled under it', () => {
    const cols = paint(
      'col',
      { r: 0, c: 5 },
      { r: 999, c: 5 },
      { cols: 3 },
      { cols: [1] },
      { x: 300 },
    )
    expect(cols.geo.colX(5)).toBe(cols.geo.colX(2))
    const x = cols.geo.colX(2)
    expect(cols.colour(x + 3, COL_HEADER_H / 2)).toBe(COLORS.headerText)
    expect(cols.colour(x - 3, COL_HEADER_H / 2)).toBe(COLORS.headerText)
    const rh = paint('row', { r: 0, c: 0 }, { r: 0, c: 99 }).geo.rh(0)
    const rows = paint(
      'row',
      { r: 5, c: 0 },
      { r: 5, c: 99 },
      { rows: 3 },
      { rows: [1] },
      { y: 3 * rh },
    )
    expect(rows.geo.rowY(5)).toBe(rows.geo.rowY(2))
    const y = rows.geo.rowY(2)
    expect(rows.colour(ROW_HEADER_W / 2, y + 3)).toBe(COLORS.headerText)
    expect(rows.colour(ROW_HEADER_W / 2, y - 3)).toBe(COLORS.headerText)
  })

  it('keeps the freeze line grey when the selection ends exactly under the frozen pane', () => {
    const cols = paint('col', { r: 0, c: 1 }, { r: 999, c: 4 }, { cols: 1 }, {}, { x: 400 })
    const mainX = cols.geo.colX(5)
    expect(cols.colour(mainX, 2)).toBe(COLORS.gridLine)
    const rows = paint('row', { r: 1, c: 0 }, { r: 4, c: 99 }, { rows: 1 }, {}, { y: 104 })
    const mainY = rows.geo.rowY(5)
    expect(rows.colour(4, mainY)).toBe(COLORS.gridLine)
  })

  it('keeps the freeze line grey when the selection starts under the frozen pane', () => {
    const { geo, colour } = paint(
      'col',
      { r: 0, c: 1 },
      { r: 999, c: 1 },
      { cols: 1 },
      {},
      { x: 50 },
    )
    expect(colour(geo.colX(0) + geo.cw(0), 2)).toBe(COLORS.gridLine)
    expect(colour(geo.colX(0) + geo.cw(0) + 1, 2)).toBe(COLORS.fullHeader)
  })

  it('does not draw a hidden column line over the selected header edge', () => {
    const { outline, run } = paint('col', { r: 0, c: 1 }, { r: 999, c: 2 }, {}, { cols: [3] })
    const [x0, , x1] = outline!
    expect(run('x', 2, 0, 900)).toEqual([x0, x1])
  })
})
