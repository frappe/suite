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

describe('the top-left cell of the view', () => {
  let grid: ReturnType<typeof mount>
  beforeEach(() => {
    document.body.innerHTML = ''
    grid = mount()
  })

  it('is A1 before any scroll', () => {
    expect(grid.getTopLeft()).toEqual({ r: 0, c: 0 })
  })

  it('moves to the cell shown at the top-left, and leaves the selection alone', () => {
    grid.setSelection({ r0: 2, c0: 1, r1: 2, c1: 1 })

    grid.showTopLeft(49, 3)

    expect(grid.getTopLeft()).toEqual({ r: 49, c: 3 })
    expect(grid.getActiveCell()).toBe('B3')
  })

  it('can be shown again after the view was scrolled', () => {
    grid.showTopLeft(49, 3)
    grid.showTopLeft(10, 0)

    expect(grid.getTopLeft()).toEqual({ r: 10, c: 0 })
  })
})
