import { describe, expect, it, vi } from 'vitest'

import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'

function mount() {
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  document.body.appendChild(canvas)
  const grid = createGrid(canvas, {
    cells: { getStyle: () => ({}) },
    host: { canEdit: () => true },
  })
  grid.resize(800, 600)
  const shift = (key: string) =>
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey: true, bubbles: true }))
  return { grid, shift }
}

describe('Shift+Arrow on whole lines scrolls only along the extended axis', () => {
  it('keeps the vertical scroll when whole columns grow sideways', () => {
    const h = mount()
    h.grid.moveTo(200, 1)
    const top = h.grid.getCellRect(200, 1).y
    h.grid.setSelection({ r0: 0, c0: 1, r1: 999, c1: 1, mode: 'col' })
    h.shift('ArrowRight')
    expect(h.grid.getSelection()).toMatchObject({ c0: 1, c1: 2, mode: 'col' })
    expect(h.grid.getCellRect(200, 1).y).toBe(top)
  })

  it('keeps the horizontal scroll when whole rows grow down', () => {
    const h = mount()
    h.grid.moveTo(1, 20)
    const left = h.grid.getCellRect(1, 20).x
    h.grid.setSelection({ r0: 1, c0: 0, r1: 1, c1: 25, mode: 'row' })
    h.shift('ArrowDown')
    expect(h.grid.getSelection()).toMatchObject({ r0: 1, r1: 2, mode: 'row' })
    expect(h.grid.getCellRect(1, 20).x).toBe(left)
  })
})
