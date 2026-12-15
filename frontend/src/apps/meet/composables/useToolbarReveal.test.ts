import { afterEach, describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'

import { EDGE_PX, FOCUSED_HIDE_MS, IDLE_HIDE_MS, useToolbarReveal } from './useToolbarReveal'

interface Pending {
  run: () => void
  ms: number
}

const HEIGHT = 800
let scope: EffectScope | null = null

afterEach(() => {
  scope?.stop()
  scope = null
})

function toolbar({ autoHide = false, focused = false } = {}) {
  const pending: Pending[] = []
  const state = { focused: ref(focused), held: ref(false) }
  scope = effectScope()
  const reveal = scope.run(() =>
    useToolbarReveal({
      autoHide: () => autoHide,
      focused: () => state.focused.value,
      held: () => state.held.value,
      viewportHeight: () => HEIGHT,
      setTimeout: (run, ms) => {
        pending.push({ run, ms })
        return pending.length
      },
      clearTimeout: (timer) => {
        const index = Number(timer) - 1
        if (pending[index]) pending[index].run = () => {}
      },
    }),
  )
  if (!reveal) throw new Error('The toolbar scope stopped')
  reveal.scheduleHide()
  const elapse = () => pending.splice(0).forEach(({ run }) => run())
  return { reveal, state, pending, elapse }
}

describe('the meeting controls while a document is on the stage', () => {
  it('get out of the way soon, and stay away while someone works in the document', async () => {
    const { reveal, state, pending, elapse } = toolbar()
    state.focused.value = true
    await nextTick()
    expect(pending.at(-1)?.ms).toBe(FOCUSED_HIDE_MS)
    elapse()
    expect(reveal.isVisible.value).toBe(false)

    reveal.onActivity({ clientY: HEIGHT / 2 })
    reveal.onActivity()
    expect(reveal.isVisible.value).toBe(false)
  })

  it('come back when the pointer reaches the top or bottom edge, and stay while hovered', async () => {
    const { reveal, state, elapse } = toolbar({ focused: true })
    elapse()
    expect(reveal.isVisible.value).toBe(false)

    reveal.onActivity({ clientY: HEIGHT - EDGE_PX / 2 })
    expect(reveal.isVisible.value).toBe(true)
    reveal.onEnter()
    state.held.value = true
    reveal.scheduleHide()
    elapse()
    expect(reveal.isVisible.value).toBe(true)

    state.held.value = false
    reveal.onLeave()
    elapse()
    expect(reveal.isVisible.value).toBe(false)
    reveal.onActivity({ clientY: EDGE_PX / 2 })
    expect(reveal.isVisible.value).toBe(true)
  })

  it('comes back when held turns true, as when keyboard focus enters the collapsed header', async () => {
    const { reveal, state, elapse } = toolbar({ focused: true })
    elapse()
    expect(reveal.isVisible.value).toBe(false)

    state.held.value = true
    await nextTick()

    expect(reveal.isVisible.value).toBe(true)
  })

  it('does not hide when focus mode begins while held, and hides once it is released', async () => {
    const { reveal, state, pending, elapse } = toolbar()
    state.held.value = true
    await nextTick()

    state.focused.value = true
    await nextTick()

    expect(pending).toEqual([])
    expect(reveal.isVisible.value).toBe(true)

    state.held.value = false
    await nextTick()
    expect(pending.at(-1)?.ms).toBe(FOCUSED_HIDE_MS)
    elapse()
    expect(reveal.isVisible.value).toBe(false)
  })

  it('stay up again once the document leaves the stage, unless the person chose to hide them', async () => {
    const { reveal, state, elapse } = toolbar({ focused: true })
    elapse()
    expect(reveal.isVisible.value).toBe(false)
    state.focused.value = false
    await nextTick()
    expect(reveal.isVisible.value).toBe(true)

    const chosen = toolbar({ autoHide: true })
    chosen.reveal.onActivity({ clientY: HEIGHT / 2 })
    expect(chosen.pending.at(-1)?.ms).toBe(IDLE_HIDE_MS)
  })
})
