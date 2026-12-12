import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { COLORS } from './constants.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import { createRenderer } from './renderer.js'
import type { Cell } from './selection.js'

type Edges = {
  left: [number, number]
  right: [number, number]
  top: [number, number]
  bottom: [number, number]
}

function edges([x, y, w, h]: number[], lw: number, k: number): Edges {
  const band = (centre: number): [number, number] => [(centre - lw / 2) * k, (centre + lw / 2) * k]
  return { left: band(x), right: band(x + w), top: band(y), bottom: band(y + h) }
}

function paint(sel: Cell, selEnd: Cell, zoom: number, dpr: number) {
  vi.stubGlobal('devicePixelRatio', dpr)
  const ctx = createMockCtx()
  let k = 1
  ctx.scale = vi.fn((s: number) => void (k = s))
  const strokes: { rect: number[]; lw: number }[] = []
  ctx.strokeRect = (...rect: number[]) => {
    if (ctx.strokeStyle === COLORS.selBorder) strokes.push({ rect, lw: ctx.lineWidth })
  }
  createRenderer(fromPartial(ctx), fromPartial(createMockGeo())).render({
    cssW: 600,
    cssH: 300,
    getValue: () => '',
    cells: {},
    sel,
    selEnd,
    selMode: 'cell',
    editing: false,
    freeze: { rows: 0, cols: 0 },
    getDiffFor: null,
    marchAnts: null,
    marchPhase: 0,
    pickerRect: null,
    colDrag: null,
    rowDrag: null,
    fillPreview: null,
    zoom,
  })
  const outline = strokes.find((s) => s.lw === 1)
  const active = strokes.at(-1)!
  return {
    k,
    outline: outline && edges(outline.rect, outline.lw, k),
    active: edges(active.rect, active.lw, k),
    activeW: active.lw,
  }
}

const SCALES = [1, 1.5, 2].flatMap((zoom) => [1, 2].map((dpr) => ({ zoom, dpr })))
const R0 = 1,
  C0 = 1,
  R1 = 3,
  C1 = 3
const ACTIVE = {
  'top-left': { r: R0, c: C0 },
  'top-right': { r: R0, c: C1 },
  'bottom-left': { r: R1, c: C0 },
  'bottom-right': { r: R1, c: C1 },
} satisfies Record<string, Cell>

afterEach(() => vi.unstubAllGlobals())

describe('active cell border inside the range outline', () => {
  for (const { zoom, dpr } of SCALES)
    for (const [where, sel] of Object.entries(ACTIVE))
      it(`is 2px, outer pixel on the outline, at ${zoom * 100}% DPR ${dpr} (${where} corner)`, () => {
        const corner = { r: sel.r === R0 ? R1 : R0, c: sel.c === C0 ? C1 : C0 }
        const { k, outline, active, activeW } = paint(sel, corner, zoom, dpr)
        expect(activeW).toBe(2)
        const o = outline!
        const cellLeft = (50 + sel.c * 100) * k
        const cellTop = (24 + sel.r * 24) * k
        expect(active.left[0]).toBe(cellLeft)
        expect(active.top[0]).toBe(cellTop)
        expect(active.right[1]).toBe(cellLeft + 101 * k)
        expect(active.bottom[1]).toBe(cellTop + 25 * k)
        expect({
          left: active.left[0] === o.left[0],
          right: active.right[1] === o.right[1],
          top: active.top[0] === o.top[0],
          bottom: active.bottom[1] === o.bottom[1],
        }).toEqual({
          left: sel.c === C0,
          right: sel.c === C1,
          top: sel.r === R0,
          bottom: sel.r === R1,
        })
        expect(active.left[0]).toBeGreaterThanOrEqual(o.left[0])
        expect(active.right[1]).toBeLessThanOrEqual(o.right[1])
        expect(active.top[0]).toBeGreaterThanOrEqual(o.top[0])
        expect(active.bottom[1]).toBeLessThanOrEqual(o.bottom[1])
      })

  for (const { zoom, dpr } of SCALES)
    it(`frames a single cell 2px inside its gridlines at ${zoom * 100}% DPR ${dpr}`, () => {
      const b2 = { r: 1, c: 1 }
      const { k, outline, active, activeW } = paint(b2, b2, zoom, dpr)
      expect(outline).toBeUndefined()
      expect(activeW).toBe(2)
      expect(active.left).toEqual([150 * k, 152 * k])
      expect(active.top).toEqual([48 * k, 50 * k])
      expect(active.right).toEqual([249 * k, 251 * k])
      expect(active.bottom).toEqual([71 * k, 73 * k])
    })
})
