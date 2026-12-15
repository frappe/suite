import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'

import { COL_HEADER_H, COLORS, ROW_HEADER_W, SEL_ALPHA } from './constants.js'
import { createSelectionPainter } from './painters/selection-painter.js'
import { createMockCtx, createMockGeo } from './painters/test-utils.js'
import { createRenderer } from './renderer.js'
import type { Cell } from './selection.js'
import type { CellBlock, MergeInfo } from './types.js'

type Rect = [number, number, number, number]

function recordingCtx() {
  const ctx = createMockCtx()
  const strokes: { rect: Rect; lineWidth: number }[] = []
  const fills: { rect: Rect; colour: string }[] = []
  ctx.strokeRect = (...rect: Rect) => strokes.push({ rect, lineWidth: ctx.lineWidth })
  ctx.fillRect = (...rect: Rect) => fills.push({ rect, colour: String(ctx.fillStyle) })
  return { ctx, strokes, fills }
}

const B2 = { r: 1, c: 1 }
const ONE: CellBlock = { r0: 1, c0: 1, r1: 1, c1: 1 }

function frame(range: CellBlock = ONE, merge: MergeInfo | null = null) {
  const { ctx, strokes, fills } = recordingCtx()
  const sp = createSelectionPainter(ctx, createMockGeo())
  sp.drawSelectionBorder(B2, range, 0, 0, 50, 24, 1000, 1000, () => merge)
  return { strokes, fills }
}

describe('selection frame', () => {
  it('strokes 2px from the cell’s gridline pixels inward', () => {
    expect(frame().strokes).toEqual([{ rect: [151, 49, 99, 23], lineWidth: 2 }])
  })

  it('frames a merged active cell on its outer gridlines', () => {
    expect(frame(ONE, { colSpan: 2, rowSpan: 3 }).strokes[0].rect).toEqual([151, 49, 199, 71])
  })

  it('keeps the whole frame on the side that meets a header', () => {
    const { ctx } = recordingCtx()
    const clips: Rect[] = []
    ctx.rect = (...r: Rect) => void clips.push(r)
    const geo = createMockGeo()
    geo.rowY.mockImplementation((r: number) => COL_HEADER_H + r * 24)
    const sp = createSelectionPainter(ctx, geo)
    const a1 = { r0: 0, c0: 0, r1: 0, c1: 0 }
    sp.drawSelectionBorder(
      { r: 0, c: 0 },
      a1,
      0,
      0,
      ROW_HEADER_W,
      COL_HEADER_H,
      1000,
      1000,
      () => null,
    )
    expect(clips[0].slice(0, 2)).toEqual([ROW_HEADER_W, COL_HEADER_H])
  })

  it('keeps the plain clip for a cell starting on the freeze line', () => {
    const { ctx } = recordingCtx()
    const clips: Rect[] = []
    ctx.rect = (...r: Rect) => void clips.push(r)
    const sp = createSelectionPainter(ctx, createMockGeo())
    sp.drawSelectionBorder(B2, ONE, 1, 0, 150, COL_HEADER_H, 1000, 1000, () => null)
    expect(clips[0].slice(0, 2)).toEqual([150, COL_HEADER_H])
  })

  it('keeps the plain clip for a cell scrolled under the frozen pane', () => {
    const { ctx } = recordingCtx()
    const clips: Rect[] = []
    ctx.rect = (...r: Rect) => void clips.push(r)
    const sp = createSelectionPainter(ctx, createMockGeo())
    sp.drawSelectionBorder(B2, ONE, 0, 0, 200, 24, 1000, 1000, () => null)
    expect(clips[0][0]).toBe(200)
  })

  it('centres a square fill handle on the gridlines’ crossing', () => {
    const { fills } = frame()
    expect(fills).toEqual([
      { rect: [246, 68, 9, 9], colour: COLORS.white },
      { rect: [247, 69, 7, 7], colour: COLORS.selHandle },
    ])
  })

  it('draws no range outline for a single cell', () => {
    expect(frame().strokes).toHaveLength(1)
  })
})

describe('fill handle and edit access', () => {
  function handles(canEdit: boolean | undefined) {
    const { ctx, fills } = recordingCtx()
    createRenderer(fromPartial(ctx), fromPartial(createMockGeo())).render({
      cssW: 600,
      cssH: 300,
      getValue: () => '',
      cells: {},
      sel: B2,
      selEnd: B2,
      selMode: 'cell',
      editing: false,
      canEdit,
      freeze: { rows: 0, cols: 0 },
      getDiffFor: null,
      marchAnts: null,
      marchPhase: 0,
      pickerRect: null,
      colDrag: null,
      rowDrag: null,
      fillPreview: null,
      zoom: 1,
    })
    return fills.filter((f) => f.colour === COLORS.selHandle && f.rect[2] === 7).length
  }

  it('draws the fill handle for an editor', () => {
    expect(handles(true)).toBe(1)
    expect(handles(undefined)).toBe(1)
  })

  it('draws no fill handle in view-only', () => {
    expect(handles(false)).toBe(0)
  })
})

describe('range outline', () => {
  const RANGE: CellBlock = { r0: 1, c0: 1, r1: 3, c1: 2 }

  function paint(sel: Cell, range: CellBlock) {
    const { ctx, strokes, fills } = recordingCtx()
    const sp = createSelectionPainter(ctx, createMockGeo())
    sp.drawRangeOutline(range, sel, () => null)
    sp.drawSelectionBorder(sel, range, 0, 0, 50, 24, 1000, 1000, () => null)
    return { strokes, fills }
  }

  it('outlines the whole range 1px on its gridline pixels, under the active frame', () => {
    expect(paint(B2, RANGE).strokes).toEqual([
      { rect: [150.5, 48.5, 200, 72], lineWidth: 1 },
      { rect: [151, 49, 99, 23], lineWidth: 2 },
    ])
  })

  it('draws no outline when the range is just the (merged) active cell', () => {
    const { ctx, strokes } = recordingCtx()
    const sp = createSelectionPainter(ctx, createMockGeo())
    sp.drawRangeOutline({ r0: 1, c0: 1, r1: 2, c1: 2 }, B2, () => ({ colSpan: 2, rowSpan: 2 }))
    expect(strokes).toEqual([])
  })

  it('draws the outline in every pane the range crosses, like the tint', () => {
    const ctx = createMockCtx()
    let outlines = 0
    let strip = false
    ctx.rect = (_x: number, _y: number, w: number, h: number) => void (strip = w === 1 || h === 1)
    ctx.strokeRect = () => {
      if (ctx.lineWidth === 1 && !strip) outlines++
    }
    const geo = createMockGeo()
    geo.frozenH = vi.fn(() => 24)
    createRenderer(fromPartial(ctx), fromPartial(geo)).render({
      cssW: 600,
      cssH: 300,
      getValue: () => '',
      cells: {},
      sel: { r: 4, c: 1 },
      selEnd: { r: 0, c: 1 },
      selMode: 'cell',
      editing: false,
      freeze: { rows: 1, cols: 0 },
      getDiffFor: null,
      marchAnts: null,
      marchPhase: 0,
      pickerRect: null,
      colDrag: null,
      rowDrag: null,
      fillPreview: null,
      zoom: 1,
    })
    expect(outlines).toBe(2)
  })

  function lineOutlines(selMode: 'row' | 'col' | 'all', selEnd: Cell, frozenCols = 0) {
    const { ctx } = recordingCtx()
    const strokes: { rect: Rect; lineWidth: number }[] = []
    let strip = false
    ctx.rect = (_x: number, _y: number, w: number, h: number) => void (strip = w === 1 || h === 1)
    ctx.strokeRect = (...rect: Rect) => {
      if (!strip) strokes.push({ rect, lineWidth: ctx.lineWidth })
    }
    const geo = createMockGeo()
    geo.frozenW = vi.fn(() => frozenCols * 100)
    createRenderer(fromPartial(ctx), fromPartial(geo)).render({
      cssW: 600,
      cssH: 300,
      getValue: () => '',
      cells: {},
      sel: B2,
      selEnd,
      selMode,
      editing: false,
      freeze: { rows: 0, cols: frozenCols },
      getDiffFor: null,
      marchAnts: null,
      marchPhase: 0,
      pickerRect: null,
      colDrag: null,
      rowDrag: null,
      fillPreview: null,
      zoom: 1,
    })
    return strokes.flatMap((s) => (s.lineWidth === 1 ? [s.rect] : []))
  }

  it('outlines a whole-row selection across every column', () => {
    expect(lineOutlines('row', { r: 2, c: 1 })).toEqual([[50.5, 48.5, 2600, 48]])
  })

  it('outlines a whole row in each pane when columns are frozen', () => {
    expect(lineOutlines('row', { r: 2, c: 1 }, 1)).toEqual([
      [50.5, 48.5, 2600, 48],
      [50.5, 48.5, 2600, 48],
    ])
  })

  it('outlines a single selected column down every row', () => {
    expect(lineOutlines('col', B2)).toEqual([[150.5, 24.5, 100, 24000]])
  })

  it('outlines a whole-sheet selection', () => {
    expect(lineOutlines('all', B2)).toEqual([[50.5, 24.5, 2600, 24000]])
  })

  it('puts the handle on the range’s far corner, wherever the active cell is', () => {
    expect(paint(B2, RANGE).fills.at(-1)!.rect).toEqual([347, 117, 7, 7])
    expect(paint({ r: 3, c: 2 }, RANGE).fills.at(-1)!.rect).toEqual([347, 117, 7, 7])
  })
})

describe('range outline while dragging', () => {
  function rangeStrokes(dragging: boolean) {
    const { ctx, strokes } = recordingCtx()
    const tints: Rect[] = []
    const saved: number[] = []
    ctx.globalAlpha = 1
    ctx.save = () => void saved.push(ctx.globalAlpha)
    ctx.restore = () => void (ctx.globalAlpha = saved.pop() ?? 1)
    ctx.fillRect = (...rect: Rect) => void (ctx.globalAlpha === SEL_ALPHA && tints.push(rect))
    createRenderer(fromPartial(ctx), fromPartial(createMockGeo())).render({
      cssW: 600,
      cssH: 300,
      getValue: () => '',
      cells: {},
      sel: B2,
      selEnd: { r: 3, c: 2 },
      selMode: 'cell',
      editing: false,
      dragging,
      freeze: { rows: 0, cols: 0 },
      getDiffFor: null,
      marchAnts: null,
      marchPhase: 0,
      pickerRect: null,
      filterRect: null,
      colDrag: null,
      rowDrag: null,
      fillPreview: null,
      zoom: 1,
    })
    return {
      outlines: strokes.filter((s) => s.lineWidth === 1).map((s) => s.rect),
      frames: strokes.filter((s) => s.lineWidth !== 1).map((s) => s.rect),
      tints,
    }
  }

  it('draws only the fill and the active cell frame while the mouse is held', () => {
    const { outlines, frames, tints } = rangeStrokes(true)
    expect(outlines).toEqual([])
    expect(frames).toEqual([[151, 49, 99, 23]])
    expect(tints).toEqual([[150, 48, 200, 72]])
  })

  it('draws the range outline once the mouse is released', () => {
    const { outlines, tints } = rangeStrokes(false)
    expect(outlines).toContainEqual([150.5, 48.5, 200, 72])
    expect(tints).toEqual([[150, 48, 200, 72]])
  })
})

describe('copy outline and formula range border', () => {
  it('draws the marching ants centred on the gridlines, like the frame', () => {
    const { ctx, strokes } = recordingCtx()
    createSelectionPainter(ctx, createMockGeo()).drawMarchingAnts(ONE, 0)
    expect(strokes).toEqual([{ rect: [150.5, 48.5, 100, 24], lineWidth: 1.5 }])
  })

  it('draws the picker border centred on the gridlines, like the frame', () => {
    const { ctx, strokes } = recordingCtx()
    createSelectionPainter(ctx, createMockGeo()).drawPickerBorder(ONE)
    expect(strokes).toEqual([{ rect: [150.5, 48.5, 100, 24], lineWidth: 1.5 }])
  })
})

describe('selection fill', () => {
  type Fill = { rect: Rect; colour: string; alpha: number }

  function fill(range: CellBlock, sel: Cell | null = B2, merge: MergeInfo | null = null) {
    const ctx = createMockCtx()
    const fills: Fill[] = []
    ctx.fillRect = (...rect: Rect) =>
      void fills.push({ rect, colour: String(ctx.fillStyle), alpha: ctx.globalAlpha ?? 1 })
    createSelectionPainter(ctx, createMockGeo()).drawSelFill(range, sel, () => merge)
    return fills
  }

  function renderOrder(selMode: 'cell' | 'row', selEnd: Cell) {
    const ctx = createMockCtx()
    const order: string[] = []
    const tints: Rect[] = []
    const saved: number[] = []
    ctx.globalAlpha = 1
    ctx.save = () => void saved.push(ctx.globalAlpha)
    ctx.restore = () => void (ctx.globalAlpha = saved.pop() ?? 1)
    ctx.fillText = (t: string) => void (t === 'x' && order.push('text'))
    ctx.fillRect = (...rect: Rect) => {
      if ((ctx.globalAlpha ?? 1) < 1) {
        order.push('tint')
        tints.push(rect)
      }
    }
    createRenderer(fromPartial(ctx), fromPartial(createMockGeo())).render({
      cssW: 600,
      cssH: 300,
      getValue: () => 'x',
      cells: {},
      sel: B2,
      selEnd,
      selMode,
      editing: false,
      freeze: { rows: 0, cols: 0 },
      getDiffFor: null,
      marchAnts: null,
      marchPhase: 0,
      pickerRect: null,
      colDrag: null,
      rowDrag: null,
      fillPreview: null,
      zoom: 1,
    })
    return { order, tints }
  }

  it('leaves a single selected cell untinted', () => {
    expect(fill(ONE)).toEqual([])
  })

  it('leaves a merged active cell untinted when it is the whole selection', () => {
    expect(fill({ r0: 1, c0: 1, r1: 2, c1: 2 }, B2, { colSpan: 2, rowSpan: 2 })).toEqual([])
  })

  it('tints the whole range, active cell included, in one see-through rect', () => {
    expect(fill({ r0: 1, c0: 1, r1: 3, c1: 3 }, { r: 2, c: 2 })).toEqual([
      { rect: [150, 48, 300, 72], colour: COLORS.selFill, alpha: SEL_ALPHA },
    ])
  })

  it('is light enough to read the cells through', () => {
    expect(SEL_ALPHA).toBeGreaterThan(0)
    expect(SEL_ALPHA).toBeLessThanOrEqual(0.1)
  })

  it('paints the tint over the cells, after their values', () => {
    const { order } = renderOrder('cell', { r: 2, c: 2 })
    expect(order).toContain('tint')
    expect(order.lastIndexOf('text')).toBeLessThan(order.indexOf('tint'))
  })

  it('tints a selected row evenly in one rect', () => {
    const { tints } = renderOrder('row', B2)
    expect(tints).toHaveLength(1)
    expect(tints[0][1]).toBe(48)
    expect(tints[0][3]).toBe(24)
  })
})
