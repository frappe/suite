import { fromPartial } from '@total-typescript/shoehorn'
import { cssVariables } from 'frappe-ui/tailwind/tokens'
import { afterEach, describe, expect, it } from 'vitest'

import { COLORS } from './constants.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import { createRenderer } from './renderer.js'
import type { CellBlock } from './types.js'

type Rect = [number, number, number, number]
type Stroke = { rect: Rect; colour: string; dash: number[]; lw: number }

function render(fillPreview: CellBlock | null, marchAnts: CellBlock | null = null) {
  const ctx = createMockCtx()
  const strokes: Stroke[] = []
  const fills: { rect: Rect; colour: string }[] = []
  let dash: number[] = []
  ctx.setLineDash = (d: number[]) => void (dash = d)
  ctx.restore = () => void (dash = [])
  ctx.strokeRect = (...rect: Rect) =>
    void strokes.push({ rect, colour: String(ctx.strokeStyle), dash, lw: ctx.lineWidth })
  ctx.fillRect = (...rect: Rect) => void fills.push({ rect, colour: String(ctx.fillStyle) })
  createRenderer(fromPartial(ctx), fromPartial(createMockGeo())).render({
    cssW: 600,
    cssH: 300,
    getValue: () => '',
    cells: {},
    sel: { r: 1, c: 1 },
    selEnd: { r: 1, c: 1 },
    selMode: 'cell',
    editing: false,
    freeze: { rows: 0, cols: 0 },
    getDiffFor: null,
    marchAnts,
    marchPhase: 0,
    pickerRect: null,
    filterRect: null,
    colDrag: null,
    rowDrag: null,
    fillPreview,
    zoom: 1,
  })
  return { strokes, fills }
}

const style = document.documentElement.style
function applyTheme(theme: 'light' | 'dark'): void {
  const vars =
    theme === 'light' ? cssVariables.light : { ...cssVariables.light, ...cssVariables.dark }
  for (const [name, value] of Object.entries(vars)) style.setProperty(name, String(value))
}

describe('fill handle preview', () => {
  const TARGET: CellBlock = { r0: 1, c0: 1, r1: 4, c1: 1 }

  afterEach(() => {
    style.cssText = ''
  })

  it.each(['light', 'dark'] as const)('reads a frappe-ui outline token in %s mode', (theme) => {
    applyTheme(theme)
    expect(COLORS.fillPreview).toBe(style.getPropertyValue('--outline-gray-5').trim())
    expect(COLORS.fillPreview).not.toBe(COLORS.white)
  })

  it('outlines the whole target with a dashed 2px line, outer pixel on the gridlines', () => {
    const preview = render(TARGET).strokes.filter((s) => s.colour === COLORS.fillPreview)
    expect(preview.length).toBeGreaterThan(0)
    for (const s of preview) {
      expect(s.rect).toEqual([151, 49, 99, 95])
      expect(s.lw).toBe(2)
      expect(s.dash.length).toBeGreaterThan(0)
    }
  })

  it('leaves the selection as it is: one cell framed and tinted', () => {
    const { strokes } = render(TARGET)
    const frame = strokes.filter((s) => s.colour === COLORS.selBorder)
    expect(frame.map((s) => s.rect)).toEqual([[151, 49, 99, 23]])
    expect(frame.every((s) => s.dash.length === 0)).toBe(true)
  })

  it('draws nothing without a fill drag', () => {
    expect(render(null).strokes.some((s) => s.colour === COLORS.fillPreview)).toBe(false)
  })

  it('keeps the copy marching ants next to it', () => {
    const ANTS: CellBlock = { r0: 6, c0: 3, r1: 7, c1: 3 }
    const ants = render(TARGET, ANTS).strokes.filter(
      (s) => s.colour === COLORS.selBorder && s.dash.length > 0,
    )
    expect(ants.length).toBeGreaterThan(0)
  })

  it('runs the copy marching ants on the active border, not outside it', () => {
    const ONE: CellBlock = { r0: 1, c0: 1, r1: 1, c1: 1 }
    const selBorder = render(null, ONE).strokes.filter((s) => s.colour === COLORS.selBorder)
    const frame = selBorder.filter((s) => s.dash.length === 0)
    const ants = selBorder.filter((s) => s.dash.length > 0)
    expect(ants.length).toBeGreaterThan(0)
    for (const s of ants) {
      expect(s.rect).toEqual(frame[0].rect)
      expect(s.lw).toBe(frame[0].lw)
    }
  })
})
