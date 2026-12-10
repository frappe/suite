import dayjs from '@/apps/calendar/utils/dayjs'
import { timeOffReturn } from '@/apps/calendar/utils/timeOff'

/** A run of whole days, first and last as `YYYY-MM-DD`, both included. */
export interface DayRange {
  first: string
  last: string
}

/** A range while days are picked on the month grid, and whether its next pick ends it. */
export interface DayPick {
  range: DayRange
  extending: boolean
}

/**
 * The range after a day is picked on the month grid: the first pick starts a range of that day,
 * a later day ends it, and any other pick starts again from that day.
 * @param extending whether the range has a first day and waits for its last
 */
export function pickDay(range: DayRange, extending: boolean, day: string): DayPick {
  if (extending && day === range.first) return { range, extending }
  if (extending && day > range.first)
    return { range: { first: range.first, last: day }, extending: false }
  return { range: { first: day, last: day }, extending: true }
}

export const rangeLength = ({ first, last }: DayRange) => dayjs(last).diff(dayjs(first), 'day') + 1

export const rangeDates = (range: DayRange) =>
  Array.from({ length: rangeLength(range) }, (_, i) =>
    dayjs(range.first).add(i, 'day').format('YYYY-MM-DD'),
  )

/** The weekdays in the range, and the weekday after it: what time off takes and when it ends. */
export const rangeWorkingDays = (range: DayRange) =>
  timeOffReturn({
    start: `${range.first}T00:00:00`,
    duration: `P${rangeLength(range)}D`,
    show_without_time: 1,
  })

/** "Wed 9 Dec", "2 – 27 Nov" or "28 Nov – 3 Dec", with the year when it is not this one. */
export function rangeLabel({ first, last }: DayRange) {
  const start = dayjs(first)
  const end = dayjs(last)
  const year = (day: dayjs.Dayjs) => (day.year() === dayjs().year() ? '' : ` ${day.year()}`)
  if (first === last) return start.format('ddd D MMM') + year(start)
  const head =
    start.format(start.isSame(end, 'month') ? 'D' : 'D MMM') +
    (start.year() === end.year() ? '' : year(start))
  return `${head} – ${end.format('D MMM')}${year(end)}`
}

/** Whether times on the range end no later than they start: on the first day, until the last. */
export const endsBeforeStart = (
  range: DayRange,
  when: { isAllDay: boolean; startTime: string; endTime: string },
) => {
  if (when.isAllDay) return false
  if (!when.startTime || !when.endTime) return true
  return !dayjs(`${range.last}T${when.endTime}`).isAfter(dayjs(`${range.first}T${when.startTime}`))
}
