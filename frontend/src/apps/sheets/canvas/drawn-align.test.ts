import { describe, expect, it, vi } from 'vitest'

import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'

function mount(styles: Record<string, { align?: string }> = {}, cells = {}) {
  document.body.innerHTML = ''
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  const grid = createGrid(canvas, { cells: { getStyle: (id) => styles[id] ?? {}, ...cells } })
  grid.resize(800, 600)
  return grid
}

describe('getDrawnAlign', () => {
  it('names the side a value is drawn on', () => {
    const grid = mount({ C1: { align: 'center' } })
    grid.setCell('A1', 'hello')
    grid.setCell('B1', 120)
    grid.setCell('C1', 120)
    expect(['A1', 'B1', 'C1', 'D1'].map((id) => grid.getDrawnAlign(id))).toEqual([
      'left',
      'right',
      'center',
      'left',
    ])
  })

  it('reads only the align and the number flag, not the conditional formats', () => {
    const getCondFormat = vi.fn(() => ({ bold: true }))
    const grid = mount({ B1: { align: 'center' } }, { getCondFormat, isNumber: () => true })
    grid.setCell('A1', 'text that is a number in the engine')
    grid.setCell('B1', 5)
    getCondFormat.mockClear()

    expect([grid.getDrawnAlign('A1'), grid.getDrawnAlign('B1')]).toEqual(['right', 'center'])
    expect(getCondFormat).not.toHaveBeenCalled()
  })
})
