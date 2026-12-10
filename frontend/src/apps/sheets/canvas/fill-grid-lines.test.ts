import { fromPartial } from '@total-typescript/shoehorn'
import { beforeEach, describe, expect, it } from 'vitest'

import { cellId } from '../utils/cells.js'
import { COL_HEADER_H, ROW_HEADER_W } from './constants.js'
import { createRenderer, type RenderOptions } from './renderer.js'

const GRID_LINE = '#E2E2E2'
const HEADER_EDGE = '#999999'
const FILL = '#92b9c6'
const OTHER_FILL = '#f6c343'

const COL_W = 100
const ROW_H = 24
const CANVAS_W = 400
const CANVAS_H = 200

type Rect = { x: number; y: number; w: number; h: number }
type Segment = [number, number, number, number]

function createRasterCtx(width: number, height: number) {
  const pixels: string[] = new Array(width * height).fill('')
  let clip: Rect = { x: 0, y: 0, w: width, h: height }
  const clipStack: Rect[] = []
  let pathRect: Rect | null = null
  let segments: Segment[] = []
  let cursor = { x: 0, y: 0 }

  const inClip = (px: number, py: number) =>
    px + 0.5 >= clip.x &&
    px + 0.5 < clip.x + clip.w &&
    py + 0.5 >= clip.y &&
    py + 0.5 < clip.y + clip.h

  const span = (from: number, extent: number): [number, number] => [
    Math.ceil(from - 0.5),
    Math.ceil(from + extent - 0.5),
  ]

  function paintRect(x: number, y: number, w: number, h: number, colour: string) {
    if (w <= 0 || h <= 0) return
    const [x0, x1] = span(x, w)
    const [y0, y1] = span(y, h)
    for (let py = Math.max(0, y0); py < Math.min(height, y1); py++)
      for (let px = Math.max(0, x0); px < Math.min(width, x1); px++)
        if (inClip(px, py)) pixels[py * width + px] = colour
  }

  function paintSegment([x0, y0, x1, y1]: Segment, colour: string, lineWidth: number) {
    if (y0 === y1)
      paintRect(Math.min(x0, x1), y0 - lineWidth / 2, Math.abs(x1 - x0), lineWidth, colour)
    else if (x0 === x1)
      paintRect(x0 - lineWidth / 2, Math.min(y0, y1), lineWidth, Math.abs(y1 - y0), colour)
  }

  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    lineCap: '',
    lineJoin: '',
    lineDashOffset: 0,
    globalAlpha: 1,

    save() {
      clipStack.push(clip)
    },
    restore() {
      clip = clipStack.pop() ?? clip
    },
    scale(k: number) {
      if (k !== 1) throw new Error(`raster ctx only supports scale 1, got ${k}`)
    },
    beginPath() {
      pathRect = null
      segments = []
    },
    rect(x: number, y: number, w: number, h: number) {
      pathRect = { x, y, w, h }
    },
    clip() {
      if (!pathRect) return
      const x = Math.max(clip.x, pathRect.x)
      const y = Math.max(clip.y, pathRect.y)
      const right = Math.min(clip.x + clip.w, pathRect.x + pathRect.w)
      const bottom = Math.min(clip.y + clip.h, pathRect.y + pathRect.h)
      clip = { x, y, w: right - x, h: bottom - y }
    },
    moveTo(x: number, y: number) {
      cursor = { x, y }
    },
    lineTo(x: number, y: number) {
      segments.push([cursor.x, cursor.y, x, y])
      cursor = { x, y }
    },
    stroke() {
      for (const s of segments) paintSegment(s, ctx.strokeStyle, ctx.lineWidth)
      segments = []
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      const lw = ctx.lineWidth
      for (const s of fromPartial<Segment[]>([
        [x, y, x + w, y],
        [x, y + h, x + w, y + h],
        [x, y, x, y + h],
        [x + w, y, x + w, y + h],
      ]))
        paintSegment(s, ctx.strokeStyle, lw)
    },
    fillRect: (x: number, y: number, w: number, h: number) => paintRect(x, y, w, h, ctx.fillStyle),
    closePath() {},
    fill() {},
    arc() {},
    arcTo() {},
    roundRect() {},
    fillText() {},
    setLineDash() {},
    measureText: (text: string) => ({ width: String(text).length * 7 }),

    at(x: number, y: number) {
      return pixels[y * width + x]
    },
  }
  return ctx
}

function createGeometry() {
  const cw = () => COL_W
  const rh = () => ROW_H
  return {
    cw,
    rh,
    colX: (c: number) => ROW_HEADER_W + c * COL_W,
    rowY: (r: number) => COL_HEADER_H + r * ROW_H,
    firstVisCol: () => 0,
    firstVisRow: () => 0,
    lastVisCol: () => 3,
    lastVisRow: () => 6,
    frozenW: () => 0,
    frozenH: () => 0,
    totalRows: () => 1000,
    totalCols: () => 26,
    hiddenByHandFrom: () => false,
  }
}

function paint(fills: Record<string, string>, over: Partial<RenderOptions> = {}, isHidden = false) {
  const ctx = createRasterCtx(CANVAS_W, CANVAS_H)
  const geo = createGeometry()
  const renderer = createRenderer(fromPartial(ctx), geo)
  const byId = new Map<string, { backgroundColor: string }>()
  for (const [key, colour] of Object.entries(fills)) {
    const [r, c] = key.split(',').map(Number)
    byId.set(cellId(r, c), { backgroundColor: colour })
  }
  renderer.render({
    cssW: CANVAS_W,
    cssH: CANVAS_H,
    getValue: () => '',
    cells: { getStyle: (id: string) => byId.get(id) ?? {}, hidesGridlines: () => isHidden },
    sel: { r: 6, c: 3 },
    selEnd: { r: 6, c: 3 },
    selMode: 'cell',
    editing: false,
    freeze: { rows: 0, cols: 0 },
    getDiffFor: null,
    marchAnts: null,
    marchPhase: 0,
    pickerRect: null,
    colDrag: null,
    zoom: 1,
    ...over,
  })
  return ctx
}

function edgesOf(r: number, c: number) {
  const x = ROW_HEADER_W + c * COL_W
  const y = COL_HEADER_H + r * ROW_H
  return {
    left: [x, y + ROW_H / 2] as const,
    right: [x + COL_W, y + ROW_H / 2] as const,
    top: [x + COL_W / 2, y] as const,
    bottom: [x + COL_W / 2, y + ROW_H] as const,
    inside: [x + COL_W / 2, y + ROW_H / 2] as const,
    insideTopLeft: [x + 1, y + 1] as const,
    insideBottomRight: [x + COL_W - 1, y + ROW_H - 1] as const,
  }
}

describe('past the edge of the sheet', () => {
  it('paints no grid lines or headers, and closes the last row and column', () => {
    const last = edgesOf(5, 2)
    const right = last.right[0]
    const bottom = last.bottom[1]
    const first = { r: 0, c: 0 }
    const ctx = paint({}, { sheetRight: right, sheetBottom: bottom, sel: first, selEnd: first })
    const blank = ctx.at(CANVAS_W - 1, CANVAS_H - 1)

    expect(ctx.at(...last.right)).toBe(GRID_LINE)
    expect(ctx.at(...last.bottom)).toBe(GRID_LINE)
    for (let y = 0; y < CANVAS_H; y++) expect(ctx.at(right + 5, y)).toBe(blank)
    for (let x = 0; x < CANVAS_W; x++) expect(ctx.at(x, bottom + 5)).toBe(blank)
  })
})

describe('a cell fill leaves the grid lines alone', () => {
  beforeEach(() => document.documentElement.removeAttribute('style'))

  it('keeps all four grid lines around a filled cell', () => {
    const ctx = paint({ '1,1': FILL })
    const e = edgesOf(1, 1)

    expect(ctx.at(...e.left)).toBe(GRID_LINE)
    expect(ctx.at(...e.top)).toBe(GRID_LINE)
    expect(ctx.at(...e.right)).toBe(GRID_LINE)
    expect(ctx.at(...e.bottom)).toBe(GRID_LINE)
  })

  it('still covers the whole cell interior with the fill', () => {
    const ctx = paint({ '1,1': FILL })
    const e = edgesOf(1, 1)

    expect(ctx.at(...e.inside)).toBe(FILL)
    expect(ctx.at(...e.insideTopLeft)).toBe(FILL)
    expect(ctx.at(...e.insideBottomRight)).toBe(FILL)
  })

  it('keeps the shared line between two filled neighbours', () => {
    const ctx = paint({ '1,1': FILL, '1,2': OTHER_FILL, '2,1': OTHER_FILL })
    const e = edgesOf(1, 1)

    expect(ctx.at(...e.right)).toBe(GRID_LINE)
    expect(ctx.at(...e.bottom)).toBe(GRID_LINE)
    expect(ctx.at(...edgesOf(1, 2).inside)).toBe(OTHER_FILL)
    expect(ctx.at(...edgesOf(2, 1).inside)).toBe(OTHER_FILL)
  })

  it('keeps the grid lines around a filled block of cells', () => {
    const fills: Record<string, string> = {}
    for (let r = 0; r <= 4; r++) fills[`${r},1`] = r % 2 === 0 ? FILL : '#ffffff'
    const ctx = paint(fills)

    for (let r = 0; r <= 4; r++) {
      const e = edgesOf(r, 1)
      expect(ctx.at(...e.left), `row ${r} left`).toBe(GRID_LINE)
      expect(ctx.at(...e.top), `row ${r} top`).toBe(r === 0 ? HEADER_EDGE : GRID_LINE)
      expect(ctx.at(...e.right), `row ${r} right`).toBe(GRID_LINE)
    }
  })
})

describe('with the gridlines hidden', () => {
  it('draws none, and leaves the headers as they are', () => {
    const shown = paint({})
    const hidden = paint({}, {}, true)
    for (let y = COL_HEADER_H + 1; y < 150; y++)
      for (let x = ROW_HEADER_W + 1; x < 340; x++) expect(hidden.at(x, y)).not.toBe(GRID_LINE)
    for (let y = 0; y < CANVAS_H; y++) expect(hidden.at(20, y)).toBe(shown.at(20, y))
    for (let x = 0; x < CANVAS_W; x++) expect(hidden.at(x, 10)).toBe(shown.at(x, 10))
  })

  it('leaves no gap between two filled neighbours', () => {
    const ctx = paint({ '1,1': FILL, '1,2': FILL, '2,1': FILL }, {}, true)
    const e = edgesOf(1, 1)
    expect([ctx.at(...e.right), ctx.at(...e.bottom)]).toEqual([FILL, FILL])
  })
})
