import { beforeEach, describe, expect, it } from 'vitest'

import { createViewModel } from '../core/view-model.js'
import { createGeometry } from './geometry.js'
import { createCellPainter } from './painters/cell-painter.js'
import { createMockCtx } from './painters/test-utils.js'
import type { CellFormat, CellProvider, MergeInfo } from './types.js'

const LONG = 'a long line of text'

interface PaintOptions {
  hidden: number[]
  values: Record<string, string>
  styles?: Record<string, CellFormat>
  merges?: Record<string, MergeInfo>
  slaves?: Record<string, string>
  c0?: number
  c1?: number
  textW?: number
}

function paint({
  hidden,
  values,
  styles = {},
  merges = {},
  slaves = {},
  c0,
  c1 = 5,
  textW = 280,
}: PaintOptions) {
  const vm = createViewModel()
  vm.setHiddenCols(hidden)
  const geo = createGeometry(vm)
  const ctx = Object.assign(createMockCtx(), { arcTo: () => {} })
  ctx.measureText.mockImplementation((text: string) => ({ width: text === LONG ? textW : 30 }))
  let clipX: [number, number] = [-Infinity, Infinity]
  const saved: [number, number][] = []
  let pending: [number, number] | null = null
  ctx.save.mockImplementation(() => saved.push(clipX))
  ctx.restore.mockImplementation(() => (clipX = saved.pop() ?? [-Infinity, Infinity]))
  ctx.rect.mockImplementation((x: number, _y: number, w: number) => (pending = [x, x + w]))
  ctx.clip.mockImplementation(() => {
    if (pending) clipX = [Math.max(clipX[0], pending[0]), Math.min(clipX[1], pending[1])]
  })
  const shown: { text: string; x0: number; x1: number }[] = []
  ctx.fillText.mockImplementation((text: string) => {
    if (clipX[1] > clipX[0]) shown.push({ text, x0: clipX[0], x1: clipX[1] })
  })
  const fills: [number, number][] = []
  ctx.fillRect.mockImplementation((x: number, _y: number, w: number) => fills.push([x, x + w]))
  const cells: CellProvider = {
    getStyle: (id) => styles[id] ?? {},
    getMergeInfo: (id) => merges[id] ?? null,
    isSlave: (id) => id in slaves,
    getMasterId: (id) => slaves[id] ?? null,
  }
  createCellPainter(ctx, geo).drawRegionCells(
    0,
    c0 ?? geo.firstVisCol(),
    0,
    c1,
    (id) => values[id] ?? '',
    cells,
    null,
    null,
    0,
    Infinity,
  )
  return { geo, shown: shown.filter((d) => TEXTS.has(d.text)), fills }
}

const TEXTS = new Set([LONG, 'merged'])

describe('text in a hidden column', () => {
  beforeEach(() => document.documentElement.removeAttribute('style'))

  it('does not show when the first column is hidden', () => {
    expect(paint({ hidden: [0], values: { A1: LONG } }).shown).toEqual([])
    expect(paint({ hidden: [0], values: { A1: LONG }, c0: 0 }).shown).toEqual([])
  })

  it.each(['left', 'right', 'center'] as const)(
    'does not show from a hidden middle column, %s-aligned',
    (align) => {
      const painted = paint({ hidden: [2], values: { C1: LONG }, styles: { C1: { align } } })
      expect(painted.shown).toEqual([])
    },
  )

  it.each(['left', 'right'] as const)(
    'does not show from several hidden columns side by side, %s-aligned',
    (align) => {
      const values = { C1: LONG, D1: LONG }
      const styles = { C1: { align }, D1: { align } }
      expect(paint({ hidden: [1, 2, 3, 4], values, styles }).shown).toEqual([])
    },
  )

  it('does not show from a hidden column just right of the view', () => {
    const painted = paint({
      hidden: [6],
      values: { G1: LONG },
      styles: { G1: { align: 'right' } },
    })
    expect(painted.shown).toEqual([])
  })
})

describe('text in a visible column', () => {
  it('runs across an empty hidden column into the next empty cell', () => {
    const { geo, shown } = paint({ hidden: [1], values: { A1: LONG } })
    expect(shown.length).toBeGreaterThan(0)
    expect(Math.max(...shown.map((d) => d.x1))).toBeGreaterThanOrEqual(geo.colX(2) + geo.cw(2) / 2)
  })

  it('runs leftwards across an empty hidden column, right-aligned', () => {
    const values = { C1: LONG }
    const { geo, shown } = paint({ hidden: [1], values, styles: { C1: { align: 'right' } } })
    expect(Math.min(...shown.map((d) => d.x0))).toBeLessThanOrEqual(geo.colX(0) + geo.cw(0) / 2)
  })
})

describe('a merged cell that starts in a hidden column', () => {
  const merges = { B1: { rowSpan: 1, colSpan: 3 } }
  const slaves = { C1: 'B1', D1: 'B1' }

  it('still draws its text and fill over its visible columns', () => {
    const { geo, shown, fills } = paint({
      hidden: [1],
      values: { B1: 'merged' },
      merges,
      slaves,
    })
    const [left, right] = [geo.colX(2), geo.colX(4)]
    expect(shown.some((d) => d.text === 'merged' && d.x0 <= left + 1 && d.x1 >= right - 2)).toBe(
      true,
    )
    expect(fills.some(([x0, x1]) => x0 <= left + 1 && x1 >= right - 1)).toBe(true)
  })

  it('still draws when the hidden run before it is long', () => {
    const hidden = Array.from({ length: 50 }, (_, i) => i + 1)
    const { geo, shown } = paint({
      hidden,
      values: { AY1: 'merged' },
      merges: { AY1: { rowSpan: 1, colSpan: 3 } },
      slaves: { AZ1: 'AY1', BA1: 'AY1' },
      c1: 60,
    })
    const [left, right] = [geo.colX(51), geo.colX(53)]
    expect(shown.some((d) => d.text === 'merged' && d.x0 <= left + 1 && d.x1 >= right - 2)).toBe(
      true,
    )
  })

  it('draws once when another of its columns is hidden too', () => {
    const { shown } = paint({
      hidden: [1, 3],
      values: { B1: 'merged' },
      merges: { B1: { rowSpan: 1, colSpan: 4 } },
      slaves: { C1: 'B1', D1: 'B1', E1: 'B1' },
    })
    expect(shown.filter((d) => d.text === 'merged')).toHaveLength(1)
  })
})
