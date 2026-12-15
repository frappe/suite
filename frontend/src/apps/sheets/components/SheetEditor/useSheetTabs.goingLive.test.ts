import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { createGrid } from '../../canvas/index.js'
import { createMockCtx } from '../../canvas/painters/test-utils.js'
import { useSheetTabs } from './useSheetTabs.js'

function mount() {
  const parent = document.createElement('div')
  const canvas = document.createElement('canvas')
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
  parent.appendChild(canvas)
  document.body.appendChild(parent)
  const activeCell = ref('A1')
  const shared: string[] = []
  const room = { isOpen: true }
  const grid = createGrid(canvas, {
    cells: { getStyle: () => ({}) },
    host: {
      canEdit: () => true,
      onSelect: (id: string) => {
        activeCell.value = id
        shared.push(id)
      },
    },
  })
  grid.resize(800, 600)
  const names = ['Sheet1']
  const loading = ref(true)
  const showInput = vi.fn()
  const tabs = useSheetTabs({
    names: () => [...names],
    run: () => {},
    currentSheet: ref('Sheet1'),
    formats: null,
    getGrid: () => grid,
    activeCell,
    showInput,
    refreshActiveFormat: () => {},
    isLoading: () => loading.value,
    shareCursor: () => {
      if (room.isOpen) shared.push(grid.getActiveCell())
    },
  })
  const goLive = (name = 'Saved') => {
    names.splice(0, names.length, name)
    tabs.syncNames()
    grid.openAt({ r: 49, c: 0 }, { r: 51, c: 1 })
    loading.value = false
  }
  const press = (key: string) =>
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  const wheel = (deltaY: number) =>
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }))
  const topRow = () => grid.getCellRect(0, 0).y
  return {
    grid,
    tabs,
    names,
    loading,
    goLive,
    press,
    wheel,
    topRow,
    activeCell,
    showInput,
    shared,
    room,
  }
}

describe('an imported sheet going live', () => {
  let h: ReturnType<typeof mount>
  beforeEach(() => {
    document.body.innerHTML = ''
    h = mount()
  })

  it('keeps a scroll made before it went live and skips the saved cell', () => {
    h.wheel(400)
    const scrolled = h.topRow()
    expect(scrolled).toBeLessThan(0)

    h.goLive()

    expect(h.topRow()).toBe(scrolled)
    expect(h.grid.getActiveCell()).toBe('A1')
  })

  it('keeps a selection made before it went live and skips the saved cell', () => {
    h.press('ArrowRight')
    h.press('ArrowDown')

    h.goLive()

    expect(h.grid.getActiveCell()).toBe('B2')
    expect(h.activeCell.value).toBe('B2')
    expect(h.showInput).toHaveBeenLastCalledWith('B2')
    expect(h.topRow()).toBe(26)
  })

  it('opens at the saved cell when the person has not moved', () => {
    h.goLive()

    expect(h.grid.getCellRect(49, 0).y).toBe(26)
    expect(h.grid.getActiveCell()).toBe('B52')
    expect(h.shared).toEqual(['B52'])
  })

  it('moves a cell kept past the end of a smaller first tab onto its last row', () => {
    for (let i = 0; i < 5; i++) h.press('ArrowDown')
    h.shared.length = 0
    h.tabs.viewRestore({ Saved: { totalRows: 3, totalCols: 2 } })

    h.goLive()

    expect(h.grid.getActiveCell()).toBe('A3')
    expect(h.activeCell.value).toBe('A3')
    expect(h.showInput).toHaveBeenLastCalledWith('A3')
    expect(h.shared).toEqual(['A3'])
  })

  it('sends a kept cell to others once when it goes live', () => {
    h.press('ArrowRight')
    h.press('ArrowDown')
    h.shared.length = 0

    h.goLive()

    expect(h.shared).toEqual(['B2'])
  })

  it('sends a kept cell on the load after the switch, once the room is open', () => {
    h.press('ArrowRight')
    h.press('ArrowDown')
    h.shared.length = 0
    h.room.isOpen = false
    h.names.splice(0, h.names.length, 'Saved')

    h.tabs.syncNames()
    h.room.isOpen = true
    h.tabs.syncNames()
    h.loading.value = false

    expect(h.grid.getActiveCell()).toBe('B2')
    expect(h.shared).toEqual(['B2'])
  })

  it('sends a kept cell once when the first tab has the same name', () => {
    h.press('ArrowDown')
    h.shared.length = 0

    h.goLive('Sheet1')

    expect(h.shared).toEqual(['A2'])
  })

  it('opens a tab at A1 once loaded, as before', () => {
    h.goLive()
    h.press('ArrowDown')
    h.names.push('Other')
    h.tabs.syncNames()

    h.tabs.switchSheet('Other')

    expect(h.grid.getActiveCell()).toBe('A1')
    expect(h.topRow()).toBe(26)
  })
})
