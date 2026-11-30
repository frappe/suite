import dayjs from '@/apps/mail/utils/dayjs'

const WEEKS = 3

export const PINNED_GROUP = 'pinned'
export const RETURNED_GROUP = 'returned'

const thisWeekOf = (now: Date | string) => dayjs(now).startOf('day').startOf('week')

const weeksEnd = (now: Date | string) => thisWeekOf(now).subtract(WEEKS, 'week')

export const dateGroup = (date: Date | string, now: Date | string = new Date()): string => {
  const day = dayjs(date)
  const today = dayjs(now).startOf('day')
  const thisWeek = thisWeekOf(now)
  const days = thisWeek.isAfter(today.subtract(1, 'day')) ? today.subtract(1, 'day') : thisWeek
  if (!day.isBefore(days)) return `day:${day.format('YYYY-MM-DD')}`
  if (!day.isBefore(weeksEnd(now))) return `week:${day.startOf('week').format('YYYY-MM-DD')}`
  return day.format('YYYY-MM')
}

export const dateGroupLabel = (key: string, now: Date | string = new Date()): string => {
  if (key === PINNED_GROUP) return __('Pinned')
  if (key === RETURNED_GROUP) return __('Reminders')
  const today = dayjs(now).startOf('day')
  if (key.startsWith('day:')) {
    const day = dayjs(key.slice(4))
    if (day.isSame(today, 'day')) return __('Today')
    if (day.isSame(today.subtract(1, 'day'), 'day')) return __('Yesterday')
    return day.format('dddd')
  }
  if (key.startsWith('week:')) {
    const weeks = String(thisWeekOf(now).diff(dayjs(key.slice(5)), 'week'))
    return weeks === '1' ? __('Last week') : __('{0} weeks ago', [weeks])
  }
  const month = dayjs(`${key}-01`)
  const end = weeksEnd(now)
  const partial = end.isSame(month, 'month') && end.isAfter(month)
  if (partial && month.isSame(now, 'month')) return __('Earlier this month')
  const name = month.format(month.year() === dayjs(now).year() ? 'MMMM' : 'MMMM YYYY')
  return partial ? __('Earlier in {0}', [name]) : name
}
