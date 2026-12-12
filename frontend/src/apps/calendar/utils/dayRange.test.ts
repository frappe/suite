import { describe, expect, it } from 'vitest'

import { pickDay, type DayPick } from '@/apps/calendar/utils/dayRange'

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
