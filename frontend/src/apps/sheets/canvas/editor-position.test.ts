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
  const editor = () => parent.querySelector('textarea')
  const openA1 = () =>
    canvas.dispatchEvent(new MouseEvent('dblclick', { clientX: 55, clientY: 30, bubbles: true }))
  return { grid, editor, openA1 }
}

const leftOf = (el, zoom = 1) => parseFloat(el.style.left) + 0.25 * zoom
const topOf = (el, zoom = 1) => parseFloat(el.style.top) + 0.25 * zoom

describe('in-cell editor stays pinned to its cell', () => {
  let h
  beforeEach(() => {
    document.body.innerHTML = ''
    h = mount()
  })

  it('opens the editor anchored to the double-clicked cell', () => {
    h.openA1()
    expect(h.grid.isEditing()).toBe(true)
    const rect = h.grid.getCellRect(0, 0)
    expect(leftOf(h.editor())).toBeCloseTo(rect.x, 3)
    expect(topOf(h.editor())).toBeCloseTo(rect.y, 3)
  })

  it('tracks its cell across a zoom-driven layout change (_applyCanvasSize)', () => {
    h.openA1()
    const before = leftOf(h.editor())
    h.grid.setZoom(2)
    const rect = h.grid.getCellRect(0, 0)
    expect(rect.x).toBeGreaterThan(before)
    expect(leftOf(h.editor(), 2)).toBeCloseTo(rect.x, 3)
    expect(topOf(h.editor(), 2)).toBeCloseTo(rect.y, 3)
  })

  it('does not touch the overlay when no edit is open (guarded no-op)', () => {
    expect(h.grid.isEditing()).toBe(false)
    h.grid.setZoom(2)
    expect(h.editor().style.display).toBe('none')
  })
})

describe('in-cell editor opens on the box the grid draws the cell in', () => {
  it('covers a whole merge and keeps a number right-aligned', () => {
    document.body.innerHTML = ''
    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
    parent.appendChild(canvas)
    document.body.appendChild(parent)
    const grid = createGrid(canvas, {
      cells: {
        getStyle: () => ({}),
        getMergeInfo: (id: string) => (id === 'A1' ? { colSpan: 2, rowSpan: 2 } : null),
        isNumber: () => true,
        getCondFormat: () => ({ bold: true }),
      },
      host: { canEdit: () => true },
    })
    grid.resize(800, 600)
    grid.setCell('A1', 42)
    canvas.dispatchEvent(new MouseEvent('dblclick', { clientX: 55, clientY: 30, bubbles: true }))
    const el = parent.querySelector('textarea')!
    const a1 = grid.getCellRect(0, 0)
    const d2 = grid.getCellRect(1, 1)
    expect(parseFloat(el.style.width)).toBeCloseTo(d2.x + d2.width - a1.x + 1.5, 3)
    expect(parseFloat(el.style.height)).toBeCloseTo(d2.y + d2.height - a1.y + 1.5, 3)
    expect(el.style.textAlign).toBe('right')
    expect(el.style.fontWeight).toBe('bold')
  })
})
