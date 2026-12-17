import type { Dayjs } from 'dayjs/esm'

export interface MonthCell {
  key: string
  date: Dayjs
  inMonth: boolean
}

/**
 * The six weeks that show a month, from the Sunday on or before its first day:
 * always six, so the grid keeps one height from month to month.
 *
 * @param month Any day of the month to show.
 * @returns 42 days, the month's own marked `inMonth`.
 */
export const monthCells = (month: Dayjs): MonthCell[] => {
  const first = month.startOf('month')
  const sunday = first.subtract(first.day(), 'day')
  return Array.from({ length: 42 }, (_, i) => {
    const date = sunday.add(i, 'day')
    return { key: date.format('YYYY-MM-DD'), date, inMonth: date.isSame(first, 'month') }
  })
}
