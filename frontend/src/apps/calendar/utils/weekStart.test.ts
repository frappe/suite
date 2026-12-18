import { afterEach, describe, expect, it, vi } from 'vitest'

import { localeWeekStart } from '@/apps/calendar/utils/weekStart'

describe('localeWeekStart', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('starts a Sunday locale on Sunday', () => {
    expect(localeWeekStart('en-US')).toBe(0)
  })

  it('starts a Monday locale on Monday', () => {
    expect(localeWeekStart('en-GB')).toBe(1)
  })

  it('reads the region when the browser has no week info', () => {
    class LocaleWithoutWeek extends Intl.Locale {}
    Object.defineProperties(LocaleWithoutWeek.prototype, {
      getWeekInfo: { value: undefined },
      weekInfo: { value: undefined },
    })
    vi.stubGlobal('Intl', { ...Intl, Locale: LocaleWithoutWeek })

    expect(localeWeekStart('en-IN')).toBe(0)
    expect(localeWeekStart('ar-EG')).toBe(6)
    expect(localeWeekStart('de-DE')).toBe(1)
    expect(localeWeekStart('en')).toBe(0)
  })
})
