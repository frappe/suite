import { describe, expect, it, vi } from 'vitest'

import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'

function mount() {
  document.body.innerHTML = ''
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

const bottomOf = (grid: ReturnType<typeof mount>, r: number) => {
  const rect = grid.getCellRect(r, 0)
  return rect.y + rect.height
}

describe('the grid getting shorter', () => {
  it('keeps the last row in view when a bar takes space under it', () => {
    const grid = mount()
    grid.moveTo(999, 0)
    expect(bottomOf(grid, 999)).toBeLessThanOrEqual(600)
    grid.resize(800, 568)
    expect(bottomOf(grid, 999)).toBeLessThanOrEqual(568)
  })

  it('does not scroll when the active cell is still in view', () => {
    const grid = mount()
    grid.moveTo(5, 0)
    const top = grid.getCellRect(0, 0).y
    grid.resize(800, 568)
    expect(grid.getCellRect(0, 0).y).toBe(top)
  })

  it('does not bring back an active cell the user scrolled away from', () => {
    const grid = mount()
    const canvas = document.querySelector('canvas')!
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 2000, cancelable: true }))
    const top = grid.getCellRect(0, 0).y
    expect(top).toBeLessThan(0)
    grid.resize(800, 300)
    expect(grid.getCellRect(0, 0).y).toBe(top)
  })
})
