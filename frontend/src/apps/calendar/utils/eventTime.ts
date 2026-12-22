import dayjs from '@/apps/calendar/utils/dayjs'
import { userTimeZone } from '@/platform/time-zone'

type Dayjs = ReturnType<typeof dayjs>

interface EventTiming {
  start: string
  duration?: string | null
  show_without_time?: boolean | 0 | 1
}

export const isAllDayEvent = (event: EventTiming): boolean => {
  const start = dayjs(event.start)
  const duration = dayjs.duration(event.duration || 'PT0S')
  return Boolean(
    event.show_without_time ||
    (start.hour() === 0 &&
      start.minute() === 0 &&
      start.second() === 0 &&
      duration.asDays() >= 1 &&
      duration.asDays() % 1 === 0),
  )
}

export const eventStartLocal = (event: EventTiming & { time_zone?: string | null }): Dayjs =>
  event.time_zone && !isAllDayEvent(event)
    ? dayjs.tz(event.start, event.time_zone).tz(userTimeZone())
    : dayjs(event.start)

/**
 * The day an event starts, in the person's zone, with the event open, in whichever view they last used.
 * @param event the event, or the occurrence of one
 * @param account the account it belongs to
 */
export const eventRoute = (
  event: EventTiming & { id: string; time_zone?: string | null; recurrence_id?: string | null },
  account: string,
) => ({
  path: `/calendar/account/${encodeURIComponent(account)}/${eventStartLocal(event).format('YYYY/M/D')}`,
  query: { event: event.id, recurrence: event.recurrence_id || undefined },
})

const eventEnd = (start: Dayjs, duration?: string | null): Dayjs =>
  start.add(dayjs.duration(duration || 'PT0S'))

const allDayLast = (start: Dayjs, duration?: string | null): Dayjs => {
  const end = eventEnd(start, duration)
  if (!end.isAfter(start)) return start.startOf('day')
  return end.subtract(1, 'millisecond').startOf('day')
}

/**
 * Where an event opened in a form ends, and the last day it covers: an all-day event's end is the
 * day after its last, and none ends on a day before it starts.
 * @param start when the event starts, in the person's zone
 * @param duration the event's ISO duration
 * @param allDay whether it is an all-day event
 */
export const eventBounds = (start: Dayjs, duration?: string | null, allDay = false) => {
  const end = eventEnd(start, duration)
  const last = allDay ? end.subtract(1, 'day') : end
  return { end, lastDay: (last.isBefore(start, 'day') ? start : last).format('YYYY-MM-DD') }
}

const allDayCount = (start: Dayjs, duration?: string | null): number =>
  allDayLast(start, duration).diff(start.startOf('day'), 'day') + 1

const OVERNIGHT_LIMIT_HOURS = 24

const isOvernight = (start: Dayjs, end: Dayjs) =>
  !end.isSame(start, 'day') && end.diff(start, 'hour', true) < OVERNIGHT_LIMIT_HOURS

export const eventLastDay = (
  start: Dayjs,
  duration?: string | null,
  allDay = false,
): Dayjs | null => {
  if (allDay) {
    const last = allDayLast(start, duration)
    return last.isSame(start, 'day') ? null : last
  }
  const end = eventEnd(start, duration)
  if (end.isSame(start, 'day') || isOvernight(start, end)) return null
  return end
}

const yearFormat = (day: Dayjs, now: Dayjs) => (day.year() === now.year() ? '' : ' YYYY')

const dayLabel = (day: Dayjs, now: Dayjs, compact = false) => {
  if (day.isSame(now, 'day')) return __('Today')
  if (day.year() !== now.year()) return day.format(`ddd, D MMM${yearFormat(day, now)}`)
  return day.format(compact ? 'ddd' : 'ddd, D MMM')
}

const dayRangeLabel = (first: Dayjs, last: Dayjs, now: Dayjs) => {
  const sharesMonth = first.isSame(last, 'month')
  const from = first.format(sharesMonth ? 'ddd, D' : `ddd, D MMM${yearFormat(first, now)}`)
  return `${from} – ${last.format(`ddd, D MMM${yearFormat(last, now)}`)}`
}

const timeRangeLabel = (start: Dayjs, end: Dayjs) => {
  if (end.isSame(start)) return start.format('h:mm a')
  const sharesMeridiem = start.format('a') === end.format('a')
  return `${start.format(sharesMeridiem ? 'h:mm' : 'h:mm a')} – ${end.format('h:mm a')}`
}

const allDayLabel = (days: number) => (days === 1 ? __('All day') : __('{0} days', [String(days)]))

const lengthLabel = (start: Dayjs, end: Dayjs) => {
  const minutes = end.diff(start, 'minute')
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return __('{0} min', [String(rest)])
  if (!rest) return __('{0} hr', [String(hours)])
  return __('{0} hr {1} min', [String(hours), String(rest)])
}

export const formatEventWhen = (
  start: Dayjs,
  duration?: string | null,
  options: {
    allDay?: boolean
    compact?: boolean
    now?: Dayjs
    length?: boolean
  } = {},
): string => {
  const { allDay = false, compact = false, now = dayjs(), length = true } = options

  if (allDay) {
    const last = eventLastDay(start, duration, true)
    const when = last ? dayRangeLabel(start, last, now) : dayLabel(start, now, compact)
    return `${when} · ${allDayLabel(allDayCount(start, duration))}`
  }

  const end = eventEnd(start, duration)

  if (eventLastDay(start, duration)) {
    const from = `${dayLabel(start, now)}, ${start.format('h:mm a')}`
    return `${from} – ${dayLabel(end, now)}, ${end.format('h:mm a')}`
  }

  if (isOvernight(start, end)) {
    const times = `${start.format('h:mm a')} – ${end.format('h:mm a ddd')}`
    if (!length) return `${dayLabel(start, now)} · ${times}`
    return `${dayLabel(start, now)} · ${times} · ${lengthLabel(start, end)}`
  }

  const times = timeRangeLabel(start, end)
  if (end.isSame(start) || !length) return `${dayLabel(start, now, compact)} · ${times}`
  return `${dayLabel(start, now, compact)} · ${times} · ${lengthLabel(start, end)}`
}
