import { describe, expect, it, vi } from 'vitest'

import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'

function mount() {
  let final = false
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  const grid = createGrid(canvas, {
    lazyValues: true,
    cells: {
      getStyle: () => ({}),
      getDisplay: () => '',
      hasFinalValue: () => final,
    },
    host: { canEdit: () => true },
  })
  grid.resize(800, 600)
  const editor = () => parent.querySelector('textarea')!
  canvas.dispatchEvent(new MouseEvent('dblclick', { clientX: 55, clientY: 30, bubbles: true }))
  editor().value = '=Sheet2!A1'
  editor().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  return { grid, shown: () => editor().style.display !== 'none', makeFinal: () => (final = true) }
}

describe('held editor across a sheet switch', () => {
  it('stays on the cell when the commit switches back to its own sheet', () => {
    const h = mount()
    expect(h.grid.isEditing()).toBe(false)
    expect(h.shown()).toBe(true)
    h.grid.clearAll({ keepEdit: true })
    expect(h.shown()).toBe(true)
    h.makeFinal()
    h.grid.render()
    expect(h.shown()).toBe(false)
  })

  it('hides at once on a real sheet change', () => {
    const h = mount()
    h.grid.clearAll()
    expect(h.shown()).toBe(false)
  })
})
