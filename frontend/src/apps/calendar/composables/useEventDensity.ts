import { computed } from 'vue'

import { api, useQuery } from '@/api'
import type { GridEvent } from '@/apps/calendar/composables/useMonthGrid'
import { userStore } from '@/apps/calendar/stores/user'
import { onShownCalendar } from '@/apps/calendar/utils/calendars'
import { fromEventZone } from '@/apps/calendar/utils/datetime'
import dayjs from '@/apps/calendar/utils/dayjs'
import { eventLastDay, isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { userTimeZone } from '@/platform/time-zone'

interface DensityRow {
  start: string
  duration?: string
  time_zone?: string
  show_without_time?: boolean | 0 | 1
  calendars: string[]
  is_declined?: boolean
}

const toGridEvent = (row: DensityRow, color: (calendar: string) => string): GridEvent => {
  const isAllDay = isAllDayEvent(row)
  const start = isAllDay ? dayjs(row.start) : fromEventZone(row.start, row.time_zone)
  const last = isAllDay
    ? (eventLastDay(start, row.duration, true) ?? start)
    : start.add(dayjs.duration(row.duration || 'PT0S'))

  return {
    fromDate: start.format('YYYY-MM-DD'),
    toDate: last.format('YYYY-MM-DD'),
    color: color(row.calendars[0] ?? ''),
    isDeclined: !!row.is_declined,
  }
}

export const useEventDensity = (
  month: () => number,
  year: () => number,
  color: (calendar: string) => string,
) => {
  const store = userStore()

  const density = useQuery(api.calendar.events.density, () => {
    if (!store.accountId) return false
    const first = dayjs(new Date(year(), month(), 1))
    return {
      account: store.accountId,
      from_date: first.subtract(7, 'day').utc().format('YYYY-MM-DD[T]HH:mm:ss[Z]'),
      to_date: first.endOf('month').add(7, 'day').utc().format('YYYY-MM-DD[T]HH:mm:ss[Z]'),
      time_zone: userTimeZone(),
    }
  })

  return {
    events: computed(() =>
      (density.data ?? [])
        .filter(onShownCalendar(store.calendars.data))
        .map((row) => toGridEvent(row, color)),
    ),
  }
}
