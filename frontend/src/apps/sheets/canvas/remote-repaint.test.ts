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
})
