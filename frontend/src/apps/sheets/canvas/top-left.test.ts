import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'

function mount() {
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  const grid = createGrid(canvas, {
    cells: { getStyle: () => ({}) },
    host: { canEdit: () => true },
  })
  grid.resize(800, 600)
  return grid
}

describe('the cells in view', () => {
  let grid: ReturnType<typeof mount>
  beforeEach(() => {
    document.body.innerHTML = ''
    grid = mount()
  })

  it('starts at A1 and reaches as far as the grid is big', () => {
    const { r0, c0, r1, c1 } = grid.getVisible()

    expect([r0, c0]).toEqual([0, 0])
    expect(r1).toBeGreaterThan(10)
    expect(c1).toBeGreaterThan(3)
    expect(grid.getCellRect(r1, 0).y).toBeLessThan(600)
    expect(grid.getCellRect(r1 + 1, 0).y).toBeGreaterThanOrEqual(600)
  })

  it('moves to the cell shown at the top-left, and leaves the selection alone', () => {
    grid.setSelection({ r0: 2, c0: 1, r1: 2, c1: 1 })

    grid.showTopLeft(49, 3)

    expect(grid.getVisible()).toMatchObject({ r0: 49, c0: 3 })
    expect(grid.getActiveCell()).toBe('B3')
  })

  it('can be shown again after the view was scrolled', () => {
    grid.showTopLeft(49, 3)
    grid.showTopLeft(10, 0)

    expect(grid.getVisible()).toMatchObject({ r0: 10, c0: 0 })
  })
})
