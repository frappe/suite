import { describe, expect, it, vi } from 'vitest'

import {
  isOwnTimeOff,
  timeOffFormOf,
  timeOffInput,
  timeOffProblem,
  timeOffReturn,
  timeOffSeriesOf,
  type TimeOffForm,
} from '@/apps/calendar/utils/timeOff'

vi.mock('@/platform/session', () => ({
  useSession: () => ({ user: { value: { timeZone: 'Asia/Kolkata' } } }),
}))

const days = (startDate: string, endDate: string): TimeOffForm => ({
  title: '',
  recurrence_rule: {},
  privacy: 'Public',
  startDate,
  endDate,
  startTime: '09:00',
  endTime: '17:00',
  isAllDay: true,
})

describe('Time off', () => {
  it('is a busy all-day event over every day picked, with no reminder and no mail', () => {
    expect(timeOffInput('acc', days('2026-12-24', '2026-12-26'), 'work', 'Time off')).toMatchObject(
      {
        account: 'acc',
        title: 'Time off',
        calendar_ids: ['work'],
        show_without_time: true,
        start: '2026-12-24T00:00:00',
        duration: 'P3D',
        free_busy_status: 'Busy',
        alerts: [],
        keywords: ['time-off'],
        draft: false,
        send_scheduling_messages: false,
      },
    )
  })

  it('keeps the title, repeat and visibility it was given', () => {
    const fridays = {
      ...days('2026-12-25', '2026-12-25'),
      title: 'School run',
      recurrence_rule: { frequency: 'weekly' as const, interval: 1, byDay: [{ day: 'fr' }] },
      privacy: 'Private',
    }
    expect(timeOffInput('acc', fridays, 'work', 'Time off')).toMatchObject({
      title: 'School run',
      recurrence_rule: { frequency: 'weekly', byDay: [{ day: 'fr' }] },
      privacy: 'Private',
      keywords: ['time-off'],
    })
  })

  it('can be part of a day', () => {
    const afternoon = { ...days('2026-12-24', '2026-12-24'), isAllDay: false, startTime: '13:00' }
    expect(timeOffInput('acc', afternoon, 'work', 'Time off')).toMatchObject({
      show_without_time: false,
      start: '2026-12-24T13:00:00',
      duration: 'PT4H',
      free_busy_status: 'Busy',
    })
  })

  it('opens for editing as the days and times it was saved with', () => {
    expect(
      timeOffFormOf({ start: '2026-12-24T00:00:00', duration: 'P3D', show_without_time: 1 }),
    ).toEqual(days('2026-12-24', '2026-12-26'))
    const weekly = { frequency: 'weekly' as const, interval: 1 }
    expect(
      timeOffFormOf({
        start: '2026-12-24T00:00:00',
        duration: 'P1D',
        show_without_time: 1,
        title: 'Holiday',
        privacy: 'Private',
        recurrence_rule: weekly,
      }),
    ).toEqual({
      ...days('2026-12-24', '2026-12-24'),
      title: 'Holiday',
      privacy: 'Private',
      recurrence_rule: weekly,
    })
    expect(
      timeOffFormOf({
        start: '2026-12-24T09:30:00',
        duration: 'PT2H',
        time_zone: 'Europe/London',
        show_without_time: 0,
      }),
    ).toEqual({
      ...days('2026-12-24', '2026-12-24'),
      isAllDay: false,
      startTime: '15:00',
      endTime: '17:00',
    })
  })

  it('opened from a Friday moved on its own, saves untouched as the series it belongs to', () => {
    const movedFriday = timeOffSeriesOf({
      start: '2026-12-18T10:00:00',
      duration: 'PT2H',
      time_zone: 'Asia/Kolkata',
      show_without_time: 0,
      recurrence_rule: { frequency: 'weekly' as const, byDay: [{ day: 'fr' }] },
      recurrence_id: '2026-12-18T13:00:00',
      master_start: '2026-12-04T13:00:00',
      master_duration: 'PT4H',
    })
    const form = timeOffFormOf(movedFriday)
    expect(form).toMatchObject({ startTime: '13:00', endTime: '17:00' })
    expect(timeOffInput('acc', form, 'work', 'Time off', movedFriday)).toMatchObject({
      start: '2026-12-04T13:00:00',
      duration: 'PT4H',
    })
  })

  it('says you are back on the next weekday, counting only weekdays off', () => {
    const friday = timeOffReturn({
      start: '2026-12-04T00:00:00',
      duration: 'P1D',
      show_without_time: 1,
    })
    expect(friday?.back.format('YYYY-MM-DD')).toBe('2026-12-07')
    expect(friday?.workingDays).toBe(1)
    const overWeekend = timeOffReturn({
      start: '2026-12-03T00:00:00',
      duration: 'P5D',
      show_without_time: 1,
    })
    expect(overWeekend?.back.format('YYYY-MM-DD')).toBe('2026-12-08')
    expect(overWeekend?.workingDays).toBe(3)
  })

  it('lines only your own days, and not for time off that was cancelled', () => {
    const off = { account: 'ih', status: 'Confirmed', keywords: ['time-off'] }
    expect(isOwnTimeOff(off, 'ih')).toBe(true)
    expect(isOwnTimeOff({ ...off, account: 'colleague' }, 'ih')).toBe(false)
    expect(isOwnTimeOff({ ...off, status: 'Cancelled' }, 'ih')).toBe(false)
  })

  it('is refused when it ends before it starts or has no calendar', () => {
    expect(timeOffProblem(days('2026-12-26', '2026-12-24'), 'work')).toBe('ends-before-start')
    expect(
      timeOffProblem(
        { ...days('2026-12-24', '2026-12-24'), isAllDay: false, endTime: '09:00' },
        'work',
      ),
    ).toBe('ends-before-start')
    expect(timeOffProblem(days('2026-12-24', '2026-12-24'), '')).toBe('no-calendar')
    expect(timeOffProblem(days('2026-12-24', '2026-12-24'), 'work')).toBeNull()
  })
})
