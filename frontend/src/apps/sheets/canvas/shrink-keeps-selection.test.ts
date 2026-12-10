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
  const onSelect = vi.fn()
  const grid = createGrid(canvas, {
    cells: { getStyle: () => ({}) },
    host: { canEdit: () => true, onSelect },
  })
  grid.resize(800, 600)
  const shrinkTo = (totalRows: number, totalCols = grid.getTotalCols()) =>
    grid.viewRestore({ ...grid.viewSnapshot(), totalRows, totalCols }, { sameSheet: true })
  return { grid, onSelect, shrinkTo }
}

describe('the selection when the sheet loses its last rows or columns', () => {
  it('moves off deleted end rows onto the last row left', () => {
    const { grid, onSelect, shrinkTo } = mount()
    shrinkTo(1997)
    grid.setSelection({ r0: 39, c0: 0, r1: 1996, c1: 25, mode: 'row' })
    onSelect.mockClear()
    shrinkTo(39)
    expect(grid.getSelection()).toEqual({ r0: 38, c0: 0, r1: 38, c1: 0, mode: 'cell' })
    expect(onSelect).toHaveBeenLastCalledWith('A39')
  })

  it('moves off deleted end columns onto the last column left', () => {
    const { grid, onSelect, shrinkTo } = mount()
    grid.setSelection({ r0: 0, c0: 23, r1: 999, c1: 25, mode: 'col' })
    onSelect.mockClear()
    shrinkTo(1000, 23)
    expect(grid.getSelection()).toEqual({ r0: 0, c0: 22, r1: 0, c1: 22, mode: 'cell' })
    expect(onSelect).toHaveBeenLastCalledWith('W1')
  })

  it('keeps the part of a range that still exists', () => {
    const { grid, shrinkTo } = mount()
    grid.setSelection({ r0: 29, c0: 0, r1: 49, c1: 2, mode: 'cell' })
    shrinkTo(39)
    expect(grid.getSelection()).toEqual({ r0: 29, c0: 0, r1: 38, c1: 2, mode: 'cell' })
  })

  it('leaves a selection inside the sheet alone', () => {
    const { grid, onSelect, shrinkTo } = mount()
    grid.setSelection({ r0: 4, c0: 1, r1: 9, c1: 3, mode: 'cell' })
    onSelect.mockClear()
    shrinkTo(39)
    expect(grid.getSelection()).toEqual({ r0: 4, c0: 1, r1: 9, c1: 3, mode: 'cell' })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('leaves the selection alone when another, shorter sheet opens', () => {
    const { grid, onSelect, shrinkTo } = mount()
    shrinkTo(5000)
    grid.setSelection({ r0: 1499, c0: 0, r1: 1499, c1: 0, mode: 'cell' })
    onSelect.mockClear()
    grid.viewRestore({ ...grid.viewSnapshot(), totalRows: 1000 })
    expect(grid.getSelection()).toEqual({ r0: 1499, c0: 0, r1: 1499, c1: 0, mode: 'cell' })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('leaves the selection alone when the sheet did not get smaller', () => {
    const { grid, onSelect, shrinkTo } = mount()
    grid.setSelection({ r0: 1499, c0: 0, r1: 1499, c1: 0, mode: 'cell' })
    onSelect.mockClear()
    shrinkTo(1000)
    expect(onSelect).not.toHaveBeenCalled()
  })
})
