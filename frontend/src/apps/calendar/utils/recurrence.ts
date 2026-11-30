import type { Dayjs } from 'dayjs'

import dayjs from '@/apps/calendar/utils/dayjs'
import type { RecurrenceRule } from '@/apps/calendar/utils/format'

const dayCode = (date: Dayjs) => date.format('dd').toLowerCase()

const weekOfMonth = (date: Dayjs) => Math.ceil(date.date() / 7)

const isLastWeekdayOfMonth = (date: Dayjs) => date.add(1, 'week').month() !== date.month()

const isLastDayOfMonth = (date: Dayjs) => date.date() === date.daysInMonth()

export const reanchoredRule = (rule: RecurrenceRule, from: Dayjs, to: Dayjs): RecurrenceRule => {
  if (!rule || from.isSame(to, 'day')) return rule

  if (rule.frequency === 'weekly') return reanchoredWeekly(rule, from, to)
  if (rule.frequency === 'monthly') return reanchoredMonthly(rule, from, to)

  return rule
}

const reanchoredWeekly = (rule: RecurrenceRule, from: Dayjs, to: Dayjs): RecurrenceRule => {
  if (!rule.byDay?.length) return rule

  const wasAnchor = dayCode(from)
  if (!rule.byDay.some((entry) => entry.day === wasAnchor)) return rule

  const nowAnchor = dayCode(to)
  const moved = rule.byDay.map((entry) =>
    entry.day === wasAnchor ? { ...entry, day: nowAnchor } : entry,
  )

  return {
    ...rule,
    byDay: moved.filter((entry, i) => moved.findIndex((other) => other.day === entry.day) === i),
  }
}

const reanchoredMonthly = (rule: RecurrenceRule, from: Dayjs, to: Dayjs): RecurrenceRule => {
  if (rule.byDay?.length) {
    const entry = rule.byDay[0]
    if (entry.day !== dayCode(from)) return rule
    return {
      ...rule,
      byDay: [
        {
          day: dayCode(to),
          nthOfPeriod: entry.nthOfPeriod === -1 && isLastWeekdayOfMonth(to) ? -1 : weekOfMonth(to),
        },
      ],
    }
  }

  if (!rule.byMonthDay?.length) return rule

  const [day] = rule.byMonthDay
  if (day === -1) return isLastDayOfMonth(to) ? rule : { ...rule, byMonthDay: [to.date()] }
  if (day !== from.date()) return rule
  return { ...rule, byMonthDay: [to.date()] }
}
