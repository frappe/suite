import { describe, expect, it } from 'vitest'

import { newDraft, type HoursRange } from './bookingPage'
import { previewDays } from './bookingPreview'
import dayjs from './dayjs'

const MONDAY_EARLY = dayjs('2026-12-07T06:00:00')

function rules(overrides: Partial<ReturnType<typeof newDraft>>, monday: HoursRange[]) {
  const draft = newDraft('Asia/Kolkata')
  return {
    ...draft,
    minimum_notice: 0,
    ...overrides,
    hours: { ...draft.hours, Monday: monday },
  }
}

function clock(minutes: number) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

function offered(day: { slots: { minutes: number }[] } | undefined) {
  return day?.slots.map((slot) => clock(slot.minutes))
}

function free(day: { slots: { minutes: number; state: string }[] } | undefined) {
  return day?.slots.filter((slot) => slot.state === 'free').map((slot) => clock(slot.minutes))
}

describe('The booking page preview', () => {
  it('starts slots at the interval and leaves out one that would run past the hours', () => {
    const hourly = rules({ length: 60, slot_interval: 'Length' }, [
      { start: '09:00', end: '12:00' },
    ])
    expect(offered(previewDays(hourly, MONDAY_EARLY)[0])).toEqual(['9:00', '10:00', '11:00'])

    const overlapping = rules({ length: 45, slot_interval: '15' }, [
      { start: '09:00', end: '10:00' },
    ])
    expect(offered(previewDays(overlapping, MONDAY_EARLY)[0])).toEqual(['9:00', '9:15'])
  })

  it('offers nothing sooner than the minimum notice or later than the days ahead', () => {
    const page = rules({ length: 60, minimum_notice: 240, days_ahead: 2 }, [
      { start: '09:00', end: '12:00' },
    ])
    const days = previewDays(page, dayjs('2026-12-07T06:30:00'))

    expect(offered(days[0])).toEqual(['11:00'])
    expect(days[0]?.hidden).toBe(2)
    expect(offered(days[1])?.at(0)).toBe('9:00')
    expect(days.slice(2).flatMap((day) => day.slots)).toEqual([])
  })

  it('blocks the times that fall inside a taken slot’s buffer', () => {
    const hours = [{ start: '09:00', end: '12:00' }]
    const buffered = previewDays(rules({ length: 30, buffer: 15 }, hours), MONDAY_EARLY)[0]
    expect(buffered?.slots.find((slot) => slot.state === 'taken')?.minutes).toBe(10 * 60)
    expect(free(buffered)).toEqual(['9:00', '11:00', '11:30'])

    const unbuffered = previewDays(rules({ length: 30, buffer: 0 }, hours), MONDAY_EARLY)[0]
    expect(free(unbuffered)).toEqual(['9:00', '9:30', '10:00', '10:30', '11:00', '11:30'])
  })
})
