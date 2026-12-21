import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { focusReturner, useContextMenu } from './useContextMenu.js'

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
    const restore = vi.fn()
    const { tabMenu, openTabMenuAt, openTabMenu } = useContextMenu({
      getGrid: () => ({}),
      getViewport: () => ({ width: 800, height: 600 }),
      refocusGrid,
    })
    const tab = document.createElement('button')
    tab.getBoundingClientRect = () => new DOMRect(120, 560, 80, 30)
    openTabMenuAt(tab, 'Sheet2', restore)
    expect(tabMenu).toMatchObject({ open: true, name: 'Sheet2', x: 120, bottom: 42 })
    await nextTick()
    tabMenu.open = false
    await nextTick()
    expect(restore).toHaveBeenCalledOnce()
    expect(refocusGrid).not.toHaveBeenCalled()

    openTabMenu({ clientX: 790, clientY: 500 }, 'Sheet1')
    expect(tabMenu).toMatchObject({ x: 580, bottom: 102 })
    await nextTick()
    tabMenu.open = false
    await nextTick()
    expect(refocusGrid).toHaveBeenCalledOnce()
    expect(restore).toHaveBeenCalledOnce()
  })
})

describe('focusReturner', () => {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('focuses the element again once nothing else holds focus', async () => {
    const back = document.createElement('button')
    document.body.append(back)
    focusReturner(back)()
    await tick()
    expect(document.activeElement).toBe(back)
    back.remove()
  })

  it('falls back to the grid when the element is gone or was the grid', async () => {
    const refocusGrid = vi.fn()
    focusReturner(document.createElement('button'), refocusGrid)()
    focusReturner(null, refocusGrid)()
    await tick()
    expect(refocusGrid).toHaveBeenCalledTimes(2)
  })

  it('takes no focus that something else already moved', async () => {
    const refocusGrid = vi.fn()
    const back = document.createElement('button')
    const other = document.createElement('input')
    document.body.append(back, other)
    focusReturner(back, refocusGrid)()
    other.focus()
    await tick()
    expect(document.activeElement).toBe(other)
    expect(refocusGrid).not.toHaveBeenCalled()
    back.remove()
    other.remove()
  })
})
