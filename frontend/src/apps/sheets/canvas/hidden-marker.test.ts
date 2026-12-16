import { fromPartial } from '@total-typescript/shoehorn'
import { cssVariables } from 'frappe-ui/tailwind/tokens'
import { afterEach, describe, expect, it } from 'vitest'

import { createViewModel, type ViewModel } from '../core/view-model.js'
import { COL_HEADER_H, COLORS, DEFAULT_COL_W, DEFAULT_ROW_H, ROW_HEADER_W } from './constants.js'
import { createGeometry } from './geometry.js'
import { createGridPainter } from './painters/grid-painter.js'
import { createHeaderPainter } from './painters/header-painter.js'
import { contrast, createMockCtx, createMockGeo } from './painters/test-utils.js'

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

  it('keeps the freeze line 2 px wide in the freeze colour', () => {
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

type Op =
  | { kind: 'rect'; colour: string; x: number; y: number; w: number; h: number }
  | { kind: 'marker'; colour: string; points: [number, number][] }

function recordOps() {
  const ctx = createMockCtx()
  const ops: Op[] = []
  let points: [number, number][] = []
  ctx.beginPath.mockImplementation(() => void (points = []))
  ctx.moveTo.mockImplementation((x: number, y: number) => void points.push([x, y]))
  ctx.lineTo.mockImplementation((x: number, y: number) => void points.push([x, y]))
  ctx.fill.mockImplementation(
    () => void ops.push({ kind: 'marker', colour: String(ctx.fillStyle), points }),
  )
  ctx.fillRect.mockImplementation(
    (x: number, y: number, w: number, h: number) =>
      void ops.push({ kind: 'rect', colour: String(ctx.fillStyle), x, y, w, h }),
  )
  return { ctx, ops }
}

const CSS_W = 900
const CSS_H = 500

function sheet(customise: (vm: ViewModel) => void) {
  const vm = createViewModel()
  vm.setTotalRows(60_000)
  customise(vm)
  const geo = createGeometry(vm)
  const { ctx, ops } = recordOps()
  const hp = createHeaderPainter(fromPartial(ctx), geo)
  const fr = vm.freeze.rows
  const fc = vm.freeze.cols
  const mainX = ROW_HEADER_W + geo.frozenW()
  const mainY = COL_HEADER_H + geo.frozenH()
  return {
    vm,
    ops,
    rows(range = { r0: -1, c0: -1, r1: -1, c1: -1 }, mode: 'cell' | 'row' = 'cell') {
      const r0 = geo.firstVisRow()
      hp.drawRowHeaders(r0, geo.lastVisRow(r0, CSS_H), fr, mainY, CSS_H, range, mode)
      return ops.filter((o) => o.kind === 'marker')
    },
    cols(range = { r0: -1, c0: -1, r1: -1, c1: -1 }, mode: 'cell' | 'col' = 'cell') {
      const c0 = geo.firstVisCol()
      hp.drawColHeaders(c0, geo.lastVisCol(c0, CSS_W), fc, mainX, CSS_W, range, mode)
      return ops.filter((o) => o.kind === 'marker')
    },
  }
}

const ys = (m: Op) => (m.kind === 'marker' ? m.points.map(([, y]) => y) : [])
const xs = (m: Op) => (m.kind === 'marker' ? m.points.map(([x]) => x) : [])
const near = (values: number[], at: number) => values.every((v) => Math.abs(v - at) <= 6)

describe('where hidden markers show', () => {
  it('marks a hidden first row', () => {
    const markers = sheet((vm) => vm.setHiddenRows([0])).rows()
    expect(markers.some((m) => near(ys(m), COL_HEADER_H))).toBe(true)
  })

  it('marks a hidden first column', () => {
    const markers = sheet((vm) => vm.setHiddenCols([0])).cols()
    expect(markers.some((m) => near(xs(m), ROW_HEADER_W))).toBe(true)
  })

  it.each([9_999, 49_999])('marks a hidden row far down the sheet (row %i + 1)', (r) => {
    const s = sheet((vm) => {
      vm.setHiddenRows([r])
      vm.scroll.y = (r - 5) * vm.defaultRowHeight
    })
    const boundary = COL_HEADER_H + r * s.vm.defaultRowHeight - s.vm.scroll.y
    expect(s.rows().some((m) => near(ys(m), boundary))).toBe(true)
  })

  it('shows no marker for rows only a filter hides', () => {
    const s = sheet((vm) => {
      vm.setHiddenRows([3, 4])
      vm.setFilterHiddenRows([3, 4])
    })
    expect(s.rows()).toHaveLength(0)
  })

  it('still marks rows hidden by hand on a sheet with a filter', () => {
    const s = sheet((vm) => {
      vm.setHiddenRows([3, 8])
      vm.setFilterHiddenRows([3])
    })
    const boundary = COL_HEADER_H + 7 * s.vm.defaultRowHeight
    const markers = s.rows()
    expect(markers).toHaveLength(2)
    for (const m of markers) expect(near(ys(m), boundary)).toBe(true)
  })

  it('marks a hidden run when a hand-hidden row sits inside filtered rows', () => {
    const s = sheet((vm) => {
      vm.setHiddenRows([3, 4, 5])
      vm.setFilterHiddenRows([3, 5])
    })
    expect(s.rows()).toHaveLength(2)
  })
})

describe('a selected header next to a hidden one', () => {
  function markersAfterTint(ops: Op[]) {
    const lastTint = ops.findLastIndex(
      (o) => o.kind === 'rect' && o.colour !== COLORS.headerBg && o.w > 0 && o.h > 0,
    )
    return ops.slice(lastTint + 1).filter((o) => o.kind === 'marker')
  }

  it('leaves the whole column marker visible', () => {
    const s = sheet((vm) => vm.setHiddenCols([2]))
    s.cols({ r0: 0, c0: 3, r1: 0, c1: 3 }, 'col')
    expect(markersAfterTint(s.ops)).toHaveLength(2)
  })

  it('leaves the whole row marker visible', () => {
    const s = sheet((vm) => vm.setHiddenRows([2]))
    s.rows({ r0: 3, c0: 0, r1: 3, c1: 0 }, 'row')
    expect(markersAfterTint(s.ops)).toHaveLength(2)
  })
})

describe('hidden markers on a whole selected header', () => {
  const style = document.documentElement.style
  const applyTheme = (theme: 'light' | 'dark') => {
    const vars =
      theme === 'light' ? cssVariables.light : { ...cssVariables.light, ...cssVariables.dark }
    for (const [name, value] of Object.entries(vars)) style.setProperty(name, String(value))
  }
  afterEach(() => {
    style.cssText = ''
  })
  const colour = (m: Op) => (m.kind === 'marker' ? m.colour : '')

  it.each(['light', 'dark'] as const)('reach 3:1 on the near-black fill in %s mode', (theme) => {
    applyTheme(theme)
    const boundaryX = ROW_HEADER_W + 2 * DEFAULT_COL_W
    const afterSel = sheet((vm) => vm.setHiddenCols([2])).cols(
      { r0: 0, c0: 3, r1: 0, c1: 3 },
      'col',
    )
    const left = afterSel.find((m) => xs(m).every((x) => x < boundaryX))!
    const right = afterSel.find((m) => xs(m).every((x) => x > boundaryX))!
    expect(colour(left)).toBe(COLORS.headerText)
    expect(contrast(colour(right), COLORS.fullHeader)).toBeGreaterThanOrEqual(3)

    const beforeSel = sheet((vm) => vm.setHiddenCols([2])).cols(
      { r0: 0, c0: 1, r1: 0, c1: 1 },
      'col',
    )
    expect(
      contrast(
        colour(beforeSel.find((m) => xs(m).every((x) => x < boundaryX))!),
        COLORS.fullHeader,
      ),
    ).toBeGreaterThanOrEqual(3)
    expect(colour(beforeSel.find((m) => xs(m).every((x) => x > boundaryX))!)).toBe(
      COLORS.headerText,
    )

    const boundaryY = COL_HEADER_H + 2 * DEFAULT_ROW_H
    const rows = sheet((vm) => vm.setHiddenRows([2])).rows({ r0: 3, c0: 0, r1: 3, c1: 0 }, 'row')
    const above = rows.find((m) => ys(m).every((y) => y < boundaryY))!
    const below = rows.find((m) => ys(m).every((y) => y > boundaryY))!
    expect(colour(above)).toBe(COLORS.headerText)
    expect(contrast(colour(below), COLORS.fullHeader)).toBeGreaterThanOrEqual(3)
  })

  it.each(['light', 'dark'] as const)('stay 3:1 on the plain header in %s mode', (theme) => {
    applyTheme(theme)
    for (const m of sheet((vm) => vm.setHiddenCols([2])).cols())
      expect(contrast(colour(m), COLORS.headerBg)).toBeGreaterThanOrEqual(3)
  })
})

describe('the header edge in dark mode', () => {
  const style = document.documentElement.style
  afterEach(() => {
    style.cssText = ''
  })

  it('is a plain grid line, apart from a selected header', () => {
    for (const [name, value] of Object.entries({ ...cssVariables.light, ...cssVariables.dark }))
      style.setProperty(name, String(value))
    expect(COLORS.gridLine).not.toBe(COLORS.activeHeader)
  })
})

describe('the freeze line colour', () => {
  const style = document.documentElement.style
  afterEach(() => {
    style.cssText = ''
  })

  it.each(['light', 'dark'] as const)('is the light grey surface token in %s mode', (theme) => {
    const vars =
      theme === 'light' ? cssVariables.light : { ...cssVariables.light, ...cssVariables.dark }
    for (const [name, value] of Object.entries(vars)) style.setProperty(name, String(value))
    expect(COLORS.freezeLine).toBe(style.getPropertyValue('--surface-gray-5').trim())
    expect(COLORS.freezeLine).not.toBe(COLORS.gridLine)
    expect(contrast(COLORS.freezeLine, COLORS.white)).toBeGreaterThan(
      contrast(COLORS.gridLine, COLORS.white),
    )
  })
})
