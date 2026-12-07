import { expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { createGrid } from '../../canvas/index.js'
import { createMockCtx } from '../../canvas/painters/test-utils.js'
import { createMergeEngine } from '../../engine/merge.js'
import { useMerge } from './useMerge.js'

it('leaves the merged cell active after a range dragged right to left is merged', () => {
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  const merge = createMergeEngine()
  const onSelect = vi.fn()
  const grid = createGrid(canvas, {
    cells: {
      getStyle: () => ({}),
      getMergeInfo: (id) => merge.getMasterInfo(id),
      isSlave: (id) => merge.isSlave(id),
      getMasterId: (id) => merge.getMasterId(id),
    },
    host: { canEdit: () => true, onSelect },
  })
  grid.resize(900, 600)
  const mouse = (event: string, r: number, c: number, target: EventTarget = canvas) => {
    const { x, y } = grid.getCellRect(r, c)
    target.dispatchEvent(
      new MouseEvent(event, { clientX: x + 5, clientY: y + 5, buttons: 1, bubbles: true }),
    )
  }
  mouse('mousedown', 1, 2)
  mouse('mousemove', 0, 0)
  mouse('mouseup', 0, 0)
  expect(grid.getSelection()).toMatchObject({ r0: 0, c0: 0, r1: 1, c1: 2 })
  expect(onSelect).toHaveBeenLastCalledWith('C2')

  const { toggleMerge } = useMerge({
    getGrid: () => grid,
    currentSheet: ref('Sheet1'),
    merge,
    history: { pushOp: vi.fn() },
    syncFlags: vi.fn(),
    markDirty: vi.fn(),
  })
  toggleMerge()
  expect(onSelect).toHaveBeenLastCalledWith('A1')
  expect(grid.getSelection()).toMatchObject({ r0: 0, c0: 0, r1: 1, c1: 2 })
})
