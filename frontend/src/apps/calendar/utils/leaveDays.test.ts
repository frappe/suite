import { describe, expect, it } from 'vitest'

import { leaveDayCount } from '@/apps/calendar/utils/leaveDays'

// Fri 25 Dec 2026 is a holiday; Sat 26 and Sun 27 are weekly offs.
const OFF = new Set(['2026-12-25', '2026-12-26', '2026-12-27'])
const WEEK = { first: '2026-12-21', last: '2026-12-27' }

describe('leaveDayCount', () => {
  it('leaves out days off unless the leave type counts them', () => {
    expect(leaveDayCount(WEEK, OFF, false, '')).toBe(4)
    expect(leaveDayCount(WEEK, OFF, true, '')).toBe(7)
  })

  it('takes half a day off for a half day, but not when it falls on a day off', () => {
    expect(leaveDayCount(WEEK, OFF, false, '2026-12-24')).toBe(3.5)
    expect(leaveDayCount(WEEK, OFF, false, '2026-12-25')).toBe(4)
    expect(
      leaveDayCount({ first: '2026-12-24', last: '2026-12-24' }, OFF, false, '2026-12-24'),
    ).toBe(0.5)
  })
})
