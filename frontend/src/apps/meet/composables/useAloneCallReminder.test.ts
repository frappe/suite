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
    return { presence, ...reminder }
  }

  it('only prompts after the last other person has been gone for two continuous minutes', async () => {
    const { presence, open } = setup()
    presence.value = 'alone'
    await nextTick()
    vi.advanceTimersByTime(600_000)
    expect(open.value).toBe(false)

    presence.value = 'shared'
    await nextTick()
    presence.value = 'alone'
    await nextTick()
    vi.advanceTimersByTime(119_999)
    expect(open.value).toBe(false)

    presence.value = 'shared'
    await nextTick()
    vi.advanceTimersByTime(1)
    expect(open.value).toBe(false)
    presence.value = 'alone'
    await nextTick()
    vi.advanceTimersByTime(119_999)
    expect(open.value).toBe(false)
    vi.advanceTimersByTime(1)
    expect(open.value).toBe(true)

    presence.value = 'shared'
    await nextTick()
    expect(open.value).toBe(false)
  })

  it('keeps Stay dismissed for the current solo period and clears pending work on leave', async () => {
    const { presence, open, stay } = setup()
    presence.value = 'shared'
    await nextTick()
    presence.value = 'alone'
    await nextTick()
    vi.advanceTimersByTime(120_000)
    expect(open.value).toBe(true)
    stay()
    expect(open.value).toBe(false)
    presence.value = 'reconnecting'
    await nextTick()
    presence.value = 'alone'
    await nextTick()
    vi.advanceTimersByTime(600_000)
    expect(open.value).toBe(false)

    presence.value = 'shared'
    await nextTick()
    presence.value = 'alone'
    await nextTick()
    presence.value = 'inactive'
    await nextTick()
    vi.advanceTimersByTime(120_000)
    expect(open.value).toBe(false)
    presence.value = 'alone'
    await nextTick()
    vi.advanceTimersByTime(120_000)
    expect(open.value).toBe(false)
  })

  it('discards elapsed time on reconnect and cancels the new timer on disposal', async () => {
    const { presence, open } = setup()
    presence.value = 'shared'
    await nextTick()
    presence.value = 'alone'
    await nextTick()
    vi.advanceTimersByTime(119_999)

    presence.value = 'reconnecting'
    await nextTick()
    vi.advanceTimersByTime(120_000)
    expect(open.value).toBe(false)
    presence.value = 'alone'
    await nextTick()
    vi.advanceTimersByTime(119_999)
    expect(open.value).toBe(false)
    vi.advanceTimersByTime(1)
    expect(open.value).toBe(true)

    presence.value = 'reconnecting'
    await nextTick()
    expect(open.value).toBe(false)
    presence.value = 'shared'
    await nextTick()
    presence.value = 'alone'
    await nextTick()
    scope.stop()
    vi.advanceTimersByTime(120_000)
    expect(open.value).toBe(false)
  })
})
