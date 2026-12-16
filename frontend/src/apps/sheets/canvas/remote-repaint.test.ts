import { afterEach, describe, expect, it, vi } from 'vitest'

import { createGrid } from './index.js'
import { createMockCtx } from './painters/test-utils.js'

describe('repainting the grid while changes from other people arrive', () => {
  afterEach(() => vi.restoreAllMocks())

  function grid() {
    const parent = document.createElement('div')
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx())
    parent.appendChild(canvas)
    document.body.appendChild(parent)
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb))
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => {
      frames[handle - 1] = () => {}
    })
    const g = createGrid(canvas, {
      cells: { getStyle: () => ({}) },
      host: { canEdit: () => true },
    })
    g.resize(800, 600)
    for (const frame of frames.splice(0)) frame(0)
    let paints = 0
    g.onRender(() => paints++)
    const nextFrame = () => {
      for (const frame of frames.splice(0)) frame(0)
    }
    return { g, paints: () => paints, nextFrame }
  }

  function receive(g: ReturnType<typeof grid>['g'], n: number) {
    const view = { ...g.viewSnapshot(), rowH: { [n]: 30 }, hiddenRows: [n + 1] }
    g.viewRestore(view, { sameSheet: true, keepFits: true })
    g.setHiddenRows([n + 1])
    g.setFilterHiddenRows([])
    g.scheduleRender()
  }

  it('paints a burst of received changes once, on the next frame', () => {
    const { g, paints, nextFrame } = grid()
    for (let n = 0; n < 50; n++) receive(g, n)
    expect(paints()).toBe(0)
    nextFrame()
    expect(paints()).toBe(1)
  })

  it('shows the last received rows and hidden rows once painted', () => {
    const { g, nextFrame } = grid()
    for (let n = 0; n < 5; n++) receive(g, n)
    nextFrame()
    expect(g.getRowHeight(4)).toBe(30)
    expect(g.getHiddenRows()).toEqual(new Set([5]))
  })

  it('never paints a filtered-out row while received changes wait for the filter', () => {
    const { g, nextFrame } = grid()
    g.setHiddenRows([4, 6, 7, 8])
    g.setFilterHiddenRows([6, 7, 8])
    nextFrame()
    const shown: number[] = []
    g.onRender(() => {
      for (const r of [6, 7, 8]) if (!g.getHiddenRows().has(r)) shown.push(r)
    })
    for (let n = 0; n < 5; n++) {
      const view = { ...g.viewSnapshot(), rowH: { [10 + n]: 30 } }
      g.viewRestore(view, { sameSheet: true, keepFits: true, keepFilter: true })
      g.scheduleRender()
      nextFrame()
    }
    g.setHiddenRows([4, 6, 7, 8])
    g.setFilterHiddenRows([6, 7, 8])
    g.scheduleRender()
    nextFrame()
    expect(shown).toEqual([])
    expect(g.getHiddenRows()).toEqual(new Set([4, 6, 7, 8]))
  })

  it('keeps a row hidden by hand and by the filter when the filter is removed elsewhere', () => {
    const { g, nextFrame } = grid()
    g.setHiddenRows([4, 6, 7, 8])
    g.setFilterHiddenRows([6, 7, 8])
    const view = { ...g.viewSnapshot(), hiddenRows: [4, 7] }
    g.viewRestore(view, { sameSheet: true, keepFits: true, keepFilter: true })
    const manual = g.viewSnapshot().hiddenRows
    expect(manual).toEqual([4, 7])
    g.setHiddenRows(manual)
    g.setFilterHiddenRows([])
    nextFrame()
    expect(g.getHiddenRows()).toEqual(new Set([4, 7]))
  })

  it('drops the filter hides when another sheet is restored', () => {
    const { g } = grid()
    g.setHiddenRows([6, 7, 8])
    g.setFilterHiddenRows([6, 7, 8])
    g.viewRestore({ hiddenRows: [2] })
    expect(g.getHiddenRows()).toEqual(new Set([2]))
  })
})
