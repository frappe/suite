import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'

function mount() {
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  const onSelect = vi.fn()
  const grid = createGrid(canvas, {
    cells: { getStyle: () => ({}) },
    host: { canEdit: () => true, onSelect },
  })
  grid.resize(800, 600)
  const press = (key: string) =>
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  const wheel = (deltaY: number) =>
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }))
  const rowTop = (r: number) => grid.getCellRect(r, 0).y
  const topRow = () => rowTop(0)
  return { grid, press, wheel, rowTop, topRow, onSelect }
}

describe('opening a sheet where its file was saved', () => {
  let h: ReturnType<typeof mount>
  beforeEach(() => {
    document.body.innerHTML = ''
    h = mount()
  })

  it('shows the saved top-left cell and selects the saved active cell', () => {
    h.grid.openAt({ r: 49, c: 0 }, { r: 51, c: 1 })

    expect(h.rowTop(49)).toBe(28)
    expect(h.grid.getActiveCell()).toBe('B52')
    expect(h.onSelect).toHaveBeenLastCalledWith('B52')
    h.press('ArrowDown')
    expect(h.grid.getActiveCell()).toBe('B53')
    expect(h.rowTop(49)).toBe(28)
  })

  it('keeps A1 selected when the saved active cell is out of view', () => {
    h.grid.openAt({ r: 49, c: 0 }, { r: 2, c: 0 })

    expect(h.rowTop(49)).toBe(28)
    expect(h.grid.getActiveCell()).toBe('A1')
  })

  it('leaves the view alone once the person has scrolled', () => {
    h.wheel(200)
    const scrolled = h.topRow()
    expect(scrolled).toBeLessThan(28)

    h.grid.openAt({ r: 49, c: 0 }, { r: 51, c: 1 })

    expect(h.topRow()).toBe(scrolled)
    expect(h.grid.getActiveCell()).toBe('A1')
  })

  it('leaves the view alone once the person has moved the selection', () => {
    h.press('ArrowRight')

    h.grid.openAt({ r: 49, c: 0 }, { r: 51, c: 1 })

    expect(h.topRow()).toBe(28)
    expect(h.grid.getActiveCell()).toBe('B1')
  })
})
