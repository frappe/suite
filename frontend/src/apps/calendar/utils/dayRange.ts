import dayjs from '@/apps/calendar/utils/dayjs'

export interface DayRange {
  first: string
  last: string
}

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

/**
 * The days a month grid for `date` can show: its month, and a week either side for the days the
 * grid shows from the months beside it, so a December grid reaches into January.
 * @param date any day in the month on show, as YYYY-MM-DD
 */
export function monthGridSpan(date: string): DayRange {
  const month = dayjs(date).startOf('month')
  return {
    first: month.subtract(1, 'week').format('YYYY-MM-DD'),
    last: month.endOf('month').add(1, 'week').format('YYYY-MM-DD'),
  }
}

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

export const endsBeforeStart = (
  range: DayRange,
  when: { isAllDay: boolean; startTime: string; endTime: string },
) => {
  if (when.isAllDay) return false
  if (!when.startTime || !when.endTime) return true
  return !dayjs(`${range.last}T${when.endTime}`).isAfter(dayjs(`${range.first}T${when.startTime}`))
}
