import type { Dayjs } from 'dayjs/esm'

import { startOfWeek } from '@/apps/calendar/utils/weekStart'

export interface MonthCell {
  key: string
  date: Dayjs
  inMonth: boolean
}

/**
 * The six weeks that show a month, from the start of the week holding its first day:
 * always six, so the grid keeps one height from month to month.
 *
 * @param month Any day of the month to show.
 * @returns 42 days, the month's own marked `inMonth`.
 */
export const monthCells = (month: Dayjs): MonthCell[] => {
  const first = month.startOf('month')
  const start = startOfWeek(first)
  return Array.from({ length: 42 }, (_, i) => {
    const date = start.add(i, 'day')
    return { key: date.format('YYYY-MM-DD'), date, inMonth: date.isSame(first, 'month') }
  })
}
