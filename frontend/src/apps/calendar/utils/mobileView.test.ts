import { describe, expect, it } from 'vitest'

import { isViewRoute } from './mobileView'

describe('isViewRoute', () => {
  it('is true for every view, on either device', () => {
    for (const name of ['calendar-day', 'calendar-week', 'calendar-month', 'calendar-agenda'])
      expect(isViewRoute(name)).toBe(true)
  })

  it('is false for the pages that are not views', () => {
    for (const name of [
      'calendar-search',
      'calendar-profile',
      'calendar-root-shortcut',
      'mail-inbox',
      undefined,
      7,
    ])
      expect(isViewRoute(name)).toBe(false)
  })
})
