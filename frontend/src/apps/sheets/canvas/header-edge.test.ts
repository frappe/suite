import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createViewModel } from '../core/view-model.js'
import { COL_HEADER_H, COLORS, OUTLINE_W, ROW_HEADER_W } from './constants.js'
import { createGeometry } from './geometry.js'
import { createMockCtx } from './painters/test-utils.js'
import { createRenderer } from './renderer.js'
import type { SelMode } from './selection.js'

type Span = [number, number]
type Op =
  | { kind: 'line'; x: Span; y: Span }
  | { kind: 'outline'; x: Span; y: Span }
  | { kind: 'grey'; x: Span; y: Span }

type Cell = { r: number; c: number }

function draw(
  sel: Cell,
  selEnd: Cell,
  { mode = 'cell', zoom = 1 }: { mode?: SelMode; zoom?: number } = {},
) {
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
    if (ctx.fillStyle === COLORS.selBorder && Math.min(w, h) <= 3)
      ops.push({ kind: 'line', x: [x, x + w], y: [y, y + h] })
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
      selMode: mode,
      freeze: vm.freeze,
      zoom,
      colDrag: null,
      rowDrag: null,
    }),
  )
  return { ops, geo, scale }
}

const overlaps = (a: Span, b: Span) => a[1] > b[0] && a[0] < b[1]
const onHeaderEdge = (o: Op) =>
  overlaps(o.y, [0, COL_HEADER_H + 1]) || overlaps(o.x, [0, ROW_HEADER_W + 1])

describe('a range touching the headers', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([1, 2])('puts its outline on the header edge pixel (DPR %i)', (dpr) => {
    vi.stubGlobal('devicePixelRatio', dpr)
    const { ops, scale } = draw({ r: 0, c: 0 }, { r: 2, c: 2 })
    expect(scale).toBe(dpr)
    const outline = ops.find((o) => o.kind === 'outline')!
    for (const edge of [...outline.x, ...outline.y])
      expect(Number.isInteger(edge * scale)).toBe(true)
    expect(outline.x).toEqual([ROW_HEADER_W, ROW_HEADER_W + OUTLINE_W])
    expect(outline.y).toEqual([COL_HEADER_H, COL_HEADER_H + OUTLINE_W])
  })

  it('draws the outline after the grey header edge lines, so it stays on top', () => {
    const { ops } = draw({ r: 0, c: 0 }, { r: 2, c: 2 })
    const lastOutline = ops.findLastIndex((o) => o.kind === 'outline')
    const edge = (o: Op) =>
      o.kind === 'grey' &&
      (overlaps(o.x, [ROW_HEADER_W, ROW_HEADER_W + OUTLINE_W]) ||
        overlaps(o.y, [COL_HEADER_H, COL_HEADER_H + OUTLINE_W]))
    expect(ops.findLastIndex(edge)).toBeGreaterThanOrEqual(0)
    expect(lastOutline).toBeGreaterThan(ops.findLastIndex(edge))
  })
})

describe('selected headers', () => {
  const cases: [string, Cell, Cell, SelMode][] = [
    ['a single cell', { r: 4, c: 3 }, { r: 4, c: 3 }, 'cell'],
    ['a range away from the headers', { r: 4, c: 3 }, { r: 6, c: 4 }, 'cell'],
    ['a range from A1', { r: 0, c: 0 }, { r: 2, c: 2 }, 'cell'],
    ['whole rows', { r: 2, c: 0 }, { r: 3, c: 0 }, 'row'],
    ['whole columns', { r: 0, c: 1 }, { r: 0, c: 2 }, 'col'],
  ]

  it.each(
    cases.flatMap(([name, a, b, mode]) => [1, 1.25].map((z) => [name, z, a, b, mode] as const)),
  )(
    'draw no selection-coloured line along the header edge for %s at zoom %s',
    (_name, zoom, sel, selEnd, mode) => {
      const { ops } = draw(sel, selEnd, { mode, zoom })
      expect(ops.filter((o) => o.kind === 'line' && onHeaderEdge(o))).toEqual([])
    },
  )
})
