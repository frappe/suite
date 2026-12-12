import { rangeDates, type DayRange } from '@/apps/calendar/utils/dayRange'

/**
 * The days Frappe HR counts for leave on `range`, by HR's own rule: every day, less half a day
 * for a half day that is not a day off, less the days off unless the leave type counts them.
 * @param daysOff the person's holidays and weekly offs, as YYYY-MM-DD
 * @param countsHolidays whether the leave type counts days off as leave days
 * @param halfDayDate the half day, or '' for none
 */
export function leaveDayCount(
  range: DayRange,
  daysOff: ReadonlySet<string>,
  countsHolidays: boolean,
  halfDayDate: string,
): number {
  const days = rangeDates(range)
  let count = days.length
  if (halfDayDate >= range.first && halfDayDate <= range.last && !daysOff.has(halfDayDate))
    count -= 0.5
  if (!countsHolidays) count -= days.filter((day) => daysOff.has(day)).length
  return count
}
