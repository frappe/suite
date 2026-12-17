import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vitest'

import { createCellPainter } from './painters/cell-painter.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import type { CellFormat, CellProvider } from './types.js'

function borderStrokes(formats: Record<string, CellFormat>, cells: Partial<CellProvider> = {}) {
  const ctx = createMockCtx()
  const strokes: { colour: string; width: number; dash: number[]; lines: number[][] }[] = []
  let dash: number[] = []
  let lines: number[][] = []
  let at: number[] = []
  ctx.setLineDash.mockImplementation((d: number[]) => void (dash = d))
  ctx.beginPath.mockImplementation(() => void (lines = []))
  ctx.moveTo.mockImplementation((x: number, y: number) => void (at = [x, y]))
  ctx.lineTo.mockImplementation((x: number, y: number) => void lines.push([...at, x, y]))
  ctx.stroke.mockImplementation(
    () => void strokes.push({ colour: String(ctx.strokeStyle), width: ctx.lineWidth, dash, lines }),
  )
  createCellPainter(fromPartial(ctx), createMockGeo()).drawRegionBorders(0, 0, 1, 2, {
    getStyle: (id) => formats[id],
    ...cells,
  })
  return { strokes, dashLeftOn: dash.length > 0 }
}

describe('border lines', () => {
  it.each([
    ['thin', 1],
    ['medium', 2],
    ['thick', 3],
  ])('draws %s as one unbroken line in its colour', (style, width) => {
    const { strokes } = borderStrokes({ A1: { borderTop: { style, color: '#ef4444' } } })
    expect(strokes).toEqual([
      { colour: '#ef4444', width, dash: [], lines: [[50.5, 24.5, 150.5, 24.5]] },
    ])
  })

  it('draws dashed and dotted as 1px broken lines that differ', () => {
    const [dashed, dotted] = ['dashed', 'dotted'].map((style) => {
      const { strokes, dashLeftOn } = borderStrokes({ A1: { borderLeft: { style } } })
      expect(strokes).toHaveLength(1)
      expect(strokes[0]!.width).toBe(1)
      expect(strokes[0]!.dash.length).toBeGreaterThan(0)
      expect(dashLeftOn).toBe(false)
      return strokes[0]!.dash
    })
    expect(dashed).not.toEqual(dotted)
  })

  it('starts the dashes of a merged cell at each column, as the cells beside it do', () => {
    const { strokes } = borderStrokes(
      { A1: { borderBottom: { style: 'dashed' } } },
      { getMergeInfo: (id) => (id === 'A1' ? { rowSpan: 1, colSpan: 3 } : null) },
    )
    expect(strokes[0]!.lines).toEqual([
      [50.5, 48.5, 150.5, 48.5],
      [150.5, 48.5, 250.5, 48.5],
      [250.5, 48.5, 350.5, 48.5],
    ])
  })
})

describe('automatic border colour', () => {
  afterEach(() => document.documentElement.style.removeProperty('--ink-gray-9'))

  it('draws a border with no colour in the theme ink, so it shows on a dark grid', () => {
    document.documentElement.style.setProperty('--ink-gray-9', '#fafafa')
    const { strokes } = borderStrokes({ A1: { borderTop: { style: 'thin' } } })
    expect(strokes.map((s) => s.colour)).toEqual(['#fafafa'])
  })

  it('keeps a border saved as black drawn black in dark mode', () => {
    document.documentElement.style.setProperty('--ink-gray-9', '#fafafa')
    const { strokes } = borderStrokes({ A1: { borderTop: { style: 'thin', color: '#000000' } } })
    expect(strokes.map((s) => s.colour)).toEqual(['#000000'])
  })
})
