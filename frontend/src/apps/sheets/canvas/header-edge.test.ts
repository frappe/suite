import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createViewModel } from '../core/view-model.js'
import { COL_HEADER_H, COLORS, OUTLINE_W, ROW_HEADER_W } from './constants.js'
import { createGeometry } from './geometry.js'
import { createMockCtx } from './painters/test-utils.js'
import { createRenderer } from './renderer.js'

type Span = [number, number]
type Op =
  | { kind: 'accent'; x: Span; y: Span }
  | { kind: 'outline'; x: Span; y: Span }
  | { kind: 'grey'; x: Span; y: Span }

function draw(sel: { r: number; c: number }, selEnd: { r: number; c: number }) {
  const vm = createViewModel()
  const geo = createGeometry(vm)
  const ctx = createMockCtx()
  const ops: Op[] = []
  let at: [number, number] = [0, 0]
  let segs: [number, number, number, number][] = []
  ctx.beginPath.mockImplementation(() => void (segs = []))
  ctx.moveTo.mockImplementation((x: number, y: number) => void (at = [x, y]))
  ctx.lineTo.mockImplementation((x: number, y: number) => {
    segs.push([at[0], at[1], x, y])
    at = [x, y]
  })
  ctx.stroke.mockImplementation(() => {
    if (ctx.strokeStyle !== COLORS.gridLine) return
    const half = ctx.lineWidth / 2
    for (const [x0, y0, x1, y1] of segs) {
      const x: Span = x0 === x1 ? [x0 - half, x0 + half] : [Math.min(x0, x1), Math.max(x0, x1)]
      const y: Span = y0 === y1 ? [y0 - half, y0 + half] : [Math.min(y0, y1), Math.max(y0, y1)]
      ops.push({ kind: 'grey', x, y })
    }
  })
  ctx.fillRect.mockImplementation((x: number, y: number, w: number, h: number) => {
    if (ctx.fillStyle === COLORS.selBorder && Math.min(w, h) <= OUTLINE_W)
      ops.push({ kind: 'accent', x: [x, x + w], y: [y, y + h] })
  })
  ctx.strokeRect.mockImplementation((x: number, y: number, w: number, h: number) => {
    if (ctx.strokeStyle !== COLORS.selBorder || ctx.lineWidth !== OUTLINE_W) return
    const half = ctx.lineWidth / 2
    ops.push({ kind: 'outline', x: [x - half, x + half], y: [y - half, y + half] })
    void w
    void h
  })
  let scale = 1
  ctx.scale.mockImplementation((k: number) => void (scale = k))
  const renderer = createRenderer(fromPartial(ctx), geo)
  renderer.render(
    fromPartial({
      cssW: 900,
      cssH: 500,
      getValue: () => '',
      cells: {},
      sel,
      selEnd,
      selMode: 'cell',
      freeze: vm.freeze,
      zoom: 1,
      colDrag: null,
      rowDrag: null,
    }),
  )
  return { ops, geo, scale }
}

const overlaps = (a: Span, b: Span) => a[1] > b[0] && a[0] < b[1]

describe('a range touching the headers', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([1, 2])('shares one line with the header line, no gap (DPR %i)', (dpr) => {
    vi.stubGlobal('devicePixelRatio', dpr)
    const { ops, scale } = draw({ r: 0, c: 0 }, { r: 2, c: 2 })
    expect(scale).toBe(dpr)
    const outline = ops.find((o) => o.kind === 'outline')!
    for (const edge of [...outline.x, ...outline.y])
      expect(Number.isInteger(edge * scale)).toBe(true)
    const rowLine = ops.filter((o) => o.kind === 'accent' && o.x[1] - o.x[0] <= OUTLINE_W)
    const colLine = ops.filter((o) => o.kind === 'accent' && o.y[1] - o.y[0] <= OUTLINE_W)
    expect(outline.x).toEqual([ROW_HEADER_W, ROW_HEADER_W + OUTLINE_W])
    expect(outline.y).toEqual([COL_HEADER_H, COL_HEADER_H + OUTLINE_W])
    expect(rowLine.length).toBeGreaterThan(0)
    expect(colLine.length).toBeGreaterThan(0)
    for (const a of rowLine) expect(a.x).toEqual(outline.x)
    for (const a of colLine) expect(a.y).toEqual(outline.y)
  })

  it('keeps the row-header line unbroken down the selected rows, nothing grey over it', () => {
    const { ops, geo } = draw({ r: 0, c: 0 }, { r: 2, c: 2 })
    const top = geo.rowY(0),
      bottom = geo.rowY(2) + geo.rh(2)
    const rowLine = ops
      .map((o, i) => ({ ...o, i }))
      .filter((o) => o.kind === 'accent' && o.x[0] === ROW_HEADER_W && o.x[1] - o.x[0] <= OUTLINE_W)
      .sort((a, b) => a.y[0] - b.y[0])
    expect(rowLine[0].y[0]).toBeLessThanOrEqual(top)
    for (let k = 1; k < rowLine.length; k++)
      expect(rowLine[k].y[0]).toBeLessThanOrEqual(rowLine[k - 1].y[1])
    expect(rowLine.at(-1)!.y[1]).toBeGreaterThanOrEqual(bottom)
    const firstAccent = Math.min(...rowLine.map((o) => o.i))
    const greyAfter = ops
      .slice(firstAccent)
      .filter(
        (o) =>
          o.kind === 'grey' &&
          overlaps(o.x, [ROW_HEADER_W, ROW_HEADER_W + OUTLINE_W]) &&
          overlaps(o.y, [top, bottom]),
      )
    expect(greyAfter).toEqual([])
  })

  it("keeps column A's header line whole when row 1 is not selected", () => {
    const { ops } = draw({ r: 2, c: 0 }, { r: 3, c: 1 })
    const corner: [Span, Span] = [
      [ROW_HEADER_W, ROW_HEADER_W + OUTLINE_W],
      [COL_HEADER_H, COL_HEADER_H + OUTLINE_W],
    ]
    const at = ops.findIndex(
      (o) => o.kind === 'accent' && overlaps(o.x, corner[0]) && overlaps(o.y, corner[1]),
    )
    expect(at).toBeGreaterThanOrEqual(0)
    const greyAfter = ops
      .slice(at)
      .filter((o) => o.kind === 'grey' && overlaps(o.x, corner[0]) && overlaps(o.y, corner[1]))
    expect(greyAfter).toEqual([])
  })

  it('draws the header line on the header edge for a range away from the headers', () => {
    const { ops, geo } = draw({ r: 4, c: 3 }, { r: 6, c: 4 })
    const accents = ops.filter((o) => o.kind === 'accent')
    const cols = accents.filter((o) => o.y[0] === COL_HEADER_H)
    const rows = accents.filter((o) => o.x[0] === ROW_HEADER_W && o.x[1] - o.x[0] <= OUTLINE_W)
    expect(cols.map((o) => o.x[0])).toEqual([geo.colX(3), geo.colX(4)])
    expect(rows.map((o) => o.y[0])).toEqual([geo.rowY(4), geo.rowY(5), geo.rowY(6)])
    expect(accents).toHaveLength(5)
  })
})
