import { describe, expect, it } from 'vitest'

import { monthGridSpan, pickDay, type DayPick } from '@/apps/calendar/utils/dayRange'

const picks = (start: DayPick, days: string[]) =>
  days.reduce((pick, day) => pickDay(pick.range, pick.extending, day), start)

describe('pickDay', () => {
  const opened: DayPick = { range: { first: '2026-12-21', last: '2026-12-21' }, extending: true }

  it('ends the range on a later day, across months', () => {
    expect(picks(opened, ['2027-01-04']).range).toEqual({ first: '2026-12-21', last: '2027-01-04' })
  })

  it('starts again from an earlier day, which the next pick then ends', () => {
    expect(picks(opened, ['2026-12-18', '2026-12-22']).range).toEqual({
      first: '2026-12-18',
      last: '2026-12-22',
    })
  })

  it('starts a new range once one is ended, even on a later day', () => {
    expect(picks(opened, ['2026-12-23', '2026-12-28'])).toEqual({
      range: { first: '2026-12-28', last: '2026-12-28' },
      extending: true,
    })
  })
})

describe('monthGridSpan', () => {
  it("covers the days a December grid shows from the next year's January", () => {
    // December 2026 on a Sunday-first or Monday-first grid runs from 29 or 30 Nov to 2 or 3 Jan.
    const { first, last } = monthGridSpan('2026-12-14')
    expect(first <= '2026-11-29').toBe(true)
    expect(last >= '2027-01-03').toBe(true)
  })
})
