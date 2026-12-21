import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { useContextMenu } from './useContextMenu.js'

describe('useContextMenu', () => {
  it('hands focus back to the grid when a menu closes', async () => {
    const refocusGrid = vi.fn()
    const { contextMenu, tabMenu } = useContextMenu({ getGrid: () => ({}), refocusGrid })
    contextMenu.open = true
    await nextTick()
    expect(refocusGrid).not.toHaveBeenCalled()
    contextMenu.open = false
    await nextTick()
    expect(refocusGrid).toHaveBeenCalledOnce()

    tabMenu.open = true
    await nextTick()
    tabMenu.open = false
    await nextTick()
    expect(refocusGrid).toHaveBeenCalledTimes(2)
  })

  it('does not when one menu replaces the other', async () => {
    const refocusGrid = vi.fn()
    const { contextMenu, openTabMenu } = useContextMenu({
      getGrid: () => ({}),
      getViewport: () => ({ width: 800, height: 600 }),
      refocusGrid,
    })
    contextMenu.open = true
    await nextTick()
    openTabMenu({ clientX: 10, clientY: 10 }, 'Sheet1')
    await nextTick()
    expect(refocusGrid).not.toHaveBeenCalled()
  })

  it('opens the tab menu above a tab from the keyboard, then hands focus back to where it was', async () => {
    const refocusGrid = vi.fn()
    const refocusTo = vi.fn()
    const { tabMenu, openTabMenuAt } = useContextMenu({
      getGrid: () => ({}),
      getViewport: () => ({ width: 800, height: 600 }),
      refocusGrid,
      refocusTo,
    })
    const tab = document.createElement('button')
    tab.getBoundingClientRect = () => new DOMRect(120, 560, 80, 30)
    const back = document.createElement('button')
    openTabMenuAt(tab, 'Sheet2', back)
    expect(tabMenu).toMatchObject({ open: true, name: 'Sheet2', x: 120, bottom: 42 })
    await nextTick()
    tabMenu.open = false
    await nextTick()
    expect(refocusTo).toHaveBeenCalledWith(back)
    expect(refocusGrid).not.toHaveBeenCalled()

    tabMenu.open = true
    await nextTick()
    tabMenu.open = false
    await nextTick()
    expect(refocusGrid).toHaveBeenCalledOnce()
  })
})
