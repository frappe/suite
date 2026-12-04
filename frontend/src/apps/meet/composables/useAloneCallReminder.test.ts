import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'

import { useAloneCallReminder } from './useAloneCallReminder'

describe('alone call reminder', () => {
  let scope: EffectScope

  beforeEach(() => {
    vi.useFakeTimers()
    scope = effectScope()
  })

  afterEach(() => {
    scope.stop()
    vi.useRealTimers()
  })

  function setup() {
    const presence = ref<'inactive' | 'reconnecting' | 'shared' | 'alone'>('inactive')
    const reminder = scope.run(() => useAloneCallReminder(() => presence.value))
    if (!reminder) throw new Error('Could not start reminder')
    async function setPresence(...states: (typeof presence.value)[]) {
      for (const state of states) {
        presence.value = state
        await nextTick()
      }
    }

    const { open } = reminder
    function openAfter(ms: number) {
      vi.advanceTimersByTime(ms)
      return open.value
    }

    return { setPresence, openAfter, ...reminder }
  }

  it('only prompts after the last other person has been gone for two continuous minutes', async () => {
    const { setPresence, openAfter, open } = setup()
    await setPresence('alone')
    expect(openAfter(600_000)).toBe(false)

    await setPresence('shared', 'alone')
    expect(openAfter(119_999)).toBe(false)

    await setPresence('shared')
    expect(openAfter(1)).toBe(false)
    await setPresence('alone')
    expect(openAfter(119_999)).toBe(false)
    expect(openAfter(1)).toBe(true)

    await setPresence('shared')
    expect(open.value).toBe(false)
  })

  it('keeps Stay dismissed for the current solo period and clears pending work on leave', async () => {
    const { setPresence, openAfter, open, stay } = setup()
    await setPresence('shared', 'alone')
    expect(openAfter(120_000)).toBe(true)
    stay()
    expect(open.value).toBe(false)
    await setPresence('reconnecting', 'alone')
    expect(openAfter(600_000)).toBe(false)

    await setPresence('shared', 'alone', 'inactive')
    expect(openAfter(120_000)).toBe(false)
    await setPresence('alone')
    expect(openAfter(120_000)).toBe(false)
  })

  it('discards elapsed time on reconnect and cancels the new timer on disposal', async () => {
    const { setPresence, openAfter, open } = setup()
    await setPresence('shared', 'alone')
    vi.advanceTimersByTime(119_999)

    await setPresence('reconnecting')
    expect(openAfter(120_000)).toBe(false)
    await setPresence('alone')
    expect(openAfter(119_999)).toBe(false)
    expect(openAfter(1)).toBe(true)

    await setPresence('reconnecting')
    expect(open.value).toBe(false)
    await setPresence('shared', 'alone')
    scope.stop()
    expect(openAfter(120_000)).toBe(false)
  })
})
