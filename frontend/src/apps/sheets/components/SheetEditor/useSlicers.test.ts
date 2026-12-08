import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { COL_HEADER_H } from '../../canvas/constants.js'
import { createSlicerEngine } from '../../engine/slicers.js'
import { useSlicers } from './useSlicers.js'

const ORIGIN = { left: 10, top: 100 }
const TOP = COL_HEADER_H
const chartAt = (x: number, y: number, sheet = 'Sheet1') => ({
  position: { x, y, width: 480, height: 320, sheet },
})

function setup(charts: ReturnType<typeof chartAt>[] = []) {
  const slicers = createSlicerEngine()
  const activeCell = ref('A1')
  const grid = {
    getCellRect: (r: number, c: number) => ({
      x: 50 + 100 * c,
      y: COL_HEADER_H + 24 * r,
      width: 100,
      height: 24,
    }),
    getViewportSize: () => ({ w: 1400, h: 800 }),
    render: vi.fn(),
  }
  const ui = useSlicers({
    sortFilter: { getRange: () => ({ r0: 0, c0: 0, r1: 4, c1: 1 }) },
    slicers,
    currentSheet: ref('Sheet1'),
    activeCell,
    contextMenu: { open: false },
    history: { push: vi.fn() },
    getGrid: () => grid,
    getGridOrigin: () => ORIGIN,
    usedCellIds: () => [],
    charts: () => charts,
    detectContiguousBlock: vi.fn(),
    repopulateGrid: vi.fn(),
    applyHiddenRows: vi.fn(),
    markDirty: vi.fn(),
  })
  const insert = async (cell = 'A1') => {
    activeCell.value = cell
    await ui.insertSlicer()
    const { x, y } = slicers.list('Sheet1').at(-1) ?? { x: NaN, y: NaN }
    return { x: x - ORIGIN.left, y: y - ORIGIN.top }
  }
  return { insert }
}

describe('a new slicer', () => {
  it('opens past a chart beside its data', async () => {
    const { insert } = setup([chartAt(266, TOP)])
    expect(await insert()).toEqual({ x: 266 + 480 + 16, y: TOP })
  })

  it('opens past three stacked charts', async () => {
    const { insert } = setup([chartAt(266, TOP), chartAt(294, TOP + 28), chartAt(322, TOP + 56)])
    expect(await insert()).toEqual({ x: 322 + 480 + 16, y: TOP })
  })

  it('ignores charts on other tabs', async () => {
    const { insert } = setup([chartAt(266, TOP, 'Sheet2')])
    expect(await insert()).toEqual({ x: 266, y: TOP })
  })

  it('opens past the slicers already there', async () => {
    const { insert } = setup()
    expect(await insert('A1')).toEqual({ x: 266, y: TOP })
    expect(await insert('B1')).toEqual({ x: 266 + 220 + 16, y: TOP })
  })
})
