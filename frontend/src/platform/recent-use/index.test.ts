import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { rememberUse, usedRecently } from './index'

describe('recent use', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('forgets a part of Suite two weeks after its last use', () => {
    rememberUse('area:mail')
    vi.advanceTimersByTime(10 * 24 * 60 * 60 * 1000)
    rememberUse('area:meet')
    expect(usedRecently('area:mail')).toBe(true)

    vi.advanceTimersByTime(5 * 24 * 60 * 60 * 1000)
    expect(usedRecently('area:mail')).toBe(false)
    expect(usedRecently('area:meet')).toBe(true)
  })

  it.each(['not json', 'null', '"text"'])('treats a damaged record %s as no use', (saved) => {
    localStorage.setItem('suite:recent-use', saved)
    expect(usedRecently('area:mail')).toBe(false)
    rememberUse('area:mail')
    expect(usedRecently('area:mail')).toBe(true)
  })
})
