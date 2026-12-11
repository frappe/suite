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
  let t = 10_000
  const wheel = (init: WheelEventInit, gap = 1000) => {
    t += gap
    const e = new WheelEvent('wheel', { cancelable: true, ...init })
    Object.defineProperty(e, 'timeStamp', { value: t })
    canvas.dispatchEvent(e)
  }
  const y = (r: number) => grid.getCellRect(r, 0).y
  const x = (c: number) => grid.getCellRect(0, c).x
  return { grid, wheel, y, x }
}

describe('mouse wheel steps the grid by whole rows', () => {
  let h: ReturnType<typeof mount>
  beforeEach(() => {
    document.body.innerHTML = ''
    h = mount()
  })

  it('puts row 5 at the top after one notch, and back after one notch up', () => {
    const top = h.y(0)
    h.wheel({ deltaY: 100 })
    expect(h.y(4)).toBe(top)
    h.wheel({ deltaY: -100 })
    expect(h.y(0)).toBe(top)
  })

  it('counts a tall wrapped row as one row', () => {
    h.grid.setRowHeight(2, 90)
    const top = h.y(0)
    h.wheel({ deltaY: 100 })
    expect(h.y(4)).toBe(top)
  })

  it('lands on the next row edge after a trackpad left the view mid-row', () => {
    const top = h.y(0)
    h.wheel({ deltaY: 10 }, 16)
    expect(h.y(1)).toBeGreaterThan(top)
    expect(h.y(1)).toBeLessThan(top + h.grid.getRowHeight(0))
    h.wheel({ deltaY: 100 }, 1000)
    expect(h.y(1)).toBe(top)
    h.wheel({ deltaY: 100 })
    expect(h.y(5)).toBe(top)
  })

  it('steps under frozen rows, keeping them in place', () => {
    h.grid.setFreeze(2, 0)
    const frozen = h.y(0)
    const firstFree = h.y(2)
    h.wheel({ deltaY: 100 })
    expect(h.y(0)).toBe(frozen)
    expect(h.y(6)).toBe(firstFree)
  })

  it('steps the same 4 rows when zoomed', () => {
    h.grid.setZoom(1.25)
    const top = h.y(0)
    h.wheel({ deltaY: 125 })
    expect(h.y(4)).toBe(top)
  })

  it('steps whole columns for Shift+wheel', () => {
    const left = h.x(0)
    h.wheel({ deltaY: 100, shiftKey: true })
    expect(h.x(4)).toBe(left)
  })

  it('keeps trackpad scrolling in free pixels', () => {
    const top = h.y(0)
    h.wheel({ deltaY: 7 }, 16)
    expect(h.y(0)).toBe(top - 7)
  })
})
