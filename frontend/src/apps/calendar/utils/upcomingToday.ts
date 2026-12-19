import dayjs from '@/apps/calendar/utils/dayjs'
import { isTimeOff } from '@/apps/calendar/utils/timeOff'

interface GridRow {
  status?: string | null
  draft?: unknown
  isDeclined?: boolean
  keywords?: string[] | null
  isAllDay?: boolean
  fromDate: string
  fromTime: string
  toDate: string
  toTime: string
}

/**
 * @returns The grid rows the sidebar lists under Upcoming events: today's, not yet over, in
 * start order. Cancelled, declined and draft events and time off stay on the grid only.
 */
export function upcomingToday<Row extends GridRow>(rows: readonly Row[], now: Date): Row[] {
  const current = dayjs(now)
  const today = current.format('YYYY-MM-DD')
  return rows
    .filter((row) => {
      if (row.status === 'Cancelled' || row.draft || row.isDeclined || isTimeOff(row)) return false
      if (row.fromDate > today || row.toDate < today) return false
      return row.isAllDay || dayjs(`${row.toDate} ${row.toTime}`).isAfter(current)
    })
    .sort((a, b) => `${a.fromDate} ${a.fromTime}`.localeCompare(`${b.fromDate} ${b.fromTime}`))
}
