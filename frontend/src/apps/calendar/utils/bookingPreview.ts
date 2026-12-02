import type { Dayjs } from 'dayjs/esm'

import { WEEKDAYS, type BookingPageDraft, type HoursRange } from './bookingPage'

export interface PreviewSlot {
  minutes: number
  state: 'free' | 'taken' | 'blocked'
}

export interface PreviewDay {
  date: Dayjs
  slots: PreviewSlot[]
  hidden: number
}

type SlotRules = Pick<
  BookingPageDraft,
  'length' | 'slot_interval' | 'buffer' | 'minimum_notice' | 'days_ahead' | 'hours'
>

const MINUTES_IN_DAY = 24 * 60
const DAYS_SHOWN = 5

function minutesOf(time: string): number {
  const [hour = 0, minute = 0] = time.split(':').map(Number)
  return hour * 60 + minute
}

function startsWithin(rules: SlotRules, ranges: readonly HoursRange[]): number[] {
  const step = rules.slot_interval === 'Length' ? rules.length : Number(rules.slot_interval)
  if (!(step > 0) || !(rules.length > 0)) return []
  const starts: number[] = []
  for (const range of ranges) {
    const closes = minutesOf(range.end) || MINUTES_IN_DAY
    for (let at = minutesOf(range.start); at + rules.length <= closes; at += step) starts.push(at)
  }
  return starts
}

function withOneTaken(starts: readonly number[], rules: SlotRules): PreviewSlot[] {
  const taken = starts[Math.min(2, starts.length - 1)]
  return starts.map((minutes) => {
    if (taken === undefined) return { minutes, state: 'free' }
    if (minutes === taken) return { minutes, state: 'taken' }
    const clear =
      minutes + rules.length + rules.buffer <= taken ||
      minutes - rules.buffer >= taken + rules.length
    return { minutes, state: clear ? 'free' : 'blocked' }
  })
}

export function previewDays(rules: SlotRules, now: Dayjs): PreviewDay[] {
  const today = now.startOf('day')
  const earliest = now.add(rules.minimum_notice, 'minute')
  return Array.from({ length: DAYS_SHOWN }, (_, offset) => {
    const date = today.add(offset, 'day')
    const weekday = WEEKDAYS[(date.day() + 6) % 7]!
    const all = offset < rules.days_ahead ? startsWithin(rules, rules.hours[weekday]) : []
    const upcoming = all.filter((at) => !date.add(at, 'minute').isBefore(now))
    const starts = upcoming.filter((at) => !date.add(at, 'minute').isBefore(earliest))
    const slots = rules.buffer
      ? withOneTaken(starts, rules)
      : starts.map((minutes) => ({ minutes, state: 'free' as const }))
    return { date, slots, hidden: upcoming.length - starts.length }
  })
}
