import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

import { useShareView } from './useShareView'

function setup() {
  const followers = ref(0)
  const renders = new Set<() => void>()
  let visible = { r0: 0, c0: 0, r1: 20, c1: 8 }
  const grid = {
    getVisible: () => visible,
    onRender: (cb: () => void) => {
      renders.add(cb)
      return () => renders.delete(cb)
    },
  }
  const shareView = vi.fn()
  const scope = effectScope()
  scope.run(() =>
    useShareView({
      followers,
      currentSheet: ref('Sheet1'),
      getGrid: () => grid,
      shareView,
      everyMs: 100,
    }),
  )
  const scrollTo = (r: number, c: number) => {
    visible = { r0: r, c0: c, r1: r + 20, c1: c + 8 }
    for (const cb of renders) cb()
  }
  return { followers, renders, shareView, scope, scrollTo }
}

let h: ReturnType<typeof setup>
afterEach(() => {
  h.scope.stop()
  vi.useRealTimers()
})

describe('sharing the cells in my view', () => {
  it('shares nothing about the view while nobody follows', () => {
    h = setup()
    h.scrollTo(30, 1)

    expect(h.renders.size).toBe(0)
    expect(h.shareView).not.toHaveBeenCalled()
  })

  it('shares the cells in view while someone follows, at most once per interval, and clears it after', async () => {
    vi.useFakeTimers()
    h = setup()
    h.followers.value = 1
    await nextTick()
    expect(h.shareView).toHaveBeenLastCalledWith({ sheet: 'Sheet1', r0: 0, c0: 0, r1: 20, c1: 8 })

    h.scrollTo(30, 1)
    h.scrollTo(31, 1)
    expect(h.shareView).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(100)
    expect(h.shareView).toHaveBeenCalledTimes(2)
    expect(h.shareView).toHaveBeenLastCalledWith({ sheet: 'Sheet1', r0: 31, c0: 1, r1: 51, c1: 9 })

    vi.advanceTimersByTime(100)
    h.scrollTo(31, 1)
    expect(h.shareView).toHaveBeenCalledTimes(2)

    h.followers.value = 0
    await nextTick()
    expect(h.shareView).toHaveBeenLastCalledWith(null)
    expect(h.renders.size).toBe(0)
  })
})
