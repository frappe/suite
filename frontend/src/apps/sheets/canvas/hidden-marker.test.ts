import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vitest'

import { COL_HEADER_H, COLORS, ROW_HEADER_W } from './constants.js'
import { createGridPainter } from './painters/grid-painter.js'
import { createHeaderPainter } from './painters/header-painter.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'

interface Stroke {
  colour: string
  width: number
  segments: [number, number, number, number][]
}

function recordStrokes() {
  const ctx = createMockCtx()
  const strokes: Stroke[] = []
  const fills: string[] = []
  let segments: Stroke['segments'] = []
  let at: [number, number] = [0, 0]
  ctx.beginPath.mockImplementation(() => void (segments = []))
  ctx.moveTo.mockImplementation((x: number, y: number) => void (at = [x, y]))
  ctx.lineTo.mockImplementation((x: number, y: number) => {
    segments.push([at[0], at[1], x, y])
    at = [x, y]
  })
  ctx.stroke.mockImplementation(() => {
    strokes.push({ colour: String(ctx.strokeStyle), width: ctx.lineWidth, segments })
  })
  ctx.fill.mockImplementation(() => void fills.push(String(ctx.fillStyle)))
  return { ctx, strokes, fills }
}

const HIDDEN = { colWidths: { 2: 0 }, rowHeights: { 3: 0 } }
const BOUNDARY_X = 50 + 1 * 100 + 100 + 0.5
const BOUNDARY_Y = 24 + 2 * 24 + 24 + 0.5

describe('hidden columns and rows in the cell area', () => {
  it('draw only the normal gridline where columns or rows are hidden', () => {
    const { ctx, strokes } = recordStrokes()
    const gp = createGridPainter(fromPartial(ctx), createMockGeo(HIDDEN))
    gp.drawGridLines(0, 0, 6, 5, 700, 400)
    expect(strokes.length).toBeGreaterThan(0)
    for (const s of strokes) {
      expect(s.colour).toBe(COLORS.gridLine)
      expect(s.width).toBe(1)
    }
    const all = strokes.flatMap((s) => s.segments)
    expect(all.some(([x0, , x1]) => x0 === BOUNDARY_X && x1 === BOUNDARY_X)).toBe(true)
    expect(all.some(([, y0, , y1]) => y0 === BOUNDARY_Y && y1 === BOUNDARY_Y)).toBe(true)
  })

  it('keeps the freeze line dark and thick', () => {
    const { ctx, strokes } = recordStrokes()
    const gp = createGridPainter(fromPartial(ctx), createMockGeo(HIDDEN))
    gp.drawFreezeSeparators(100, 24, 700, 400)
    expect(strokes).toHaveLength(1)
    expect(strokes[0].colour).toBe(COLORS.freezeLine)
    expect(strokes[0].width).toBe(2)
  })
})

describe('hidden columns and rows in the headers', () => {
  function headers() {
    const { ctx, strokes, fills } = recordStrokes()
    const hp = createHeaderPainter(fromPartial(ctx), createMockGeo(HIDDEN))
    const range = { r0: 0, c0: 0, r1: 0, c1: 0 }
    hp.drawColHeaders(0, 5, 0, ROW_HEADER_W, 700, range, 'cell')
    hp.drawRowHeaders(0, 6, 0, COL_HEADER_H, 400, range, 'cell')
    return { strokes, fills }
  }

  it('draw no freeze-style line at the hidden boundary', () => {
    const { strokes } = headers()
    for (const s of strokes) {
      expect(s.colour).not.toBe(COLORS.freezeLine)
      expect(s.width).toBe(1)
    }
  })

  it('still draw a marker at each hidden boundary', () => {
    const { fills } = headers()
    expect(fills).toHaveLength(4)
    for (const f of fills) expect(f).toBe(COLORS.headerText)
  })
})
