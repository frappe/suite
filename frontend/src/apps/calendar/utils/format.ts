import { isEmail } from '@/apps/calendar/utils'
import dayjs from '@/apps/calendar/utils/dayjs'

const DAYS_MAP = new Map<string, string>([
  ['su', 'Sunday'],
  ['mo', 'Monday'],
  ['tu', 'Tuesday'],
  ['we', 'Wednesday'],
  ['th', 'Thursday'],
  ['fr', 'Friday'],
  ['sa', 'Saturday'],
])

const DAY_ORDER = [...DAYS_MAP.keys()]
const dayIndex = (day: string) => {
  const index = DAY_ORDER.indexOf(day)
  return index === -1 ? DAY_ORDER.length : index
}

const getByDayMessage = (byDay?: { day: string; nthOfPeriod?: number }[]) => {
  if (!byDay?.length) return ''
  const [first] = byDay

  if (first.nthOfPeriod === -1) return __(' on the last {0}', [DAYS_MAP.get(first.day) ?? ''])

  if (first.nthOfPeriod != null)
    return __(' on the {0} {1}', [getNthLabel(first.nthOfPeriod), DAYS_MAP.get(first.day) ?? ''])

  return __(' on {0}', [
    [...byDay]
      .sort((a, b) => dayIndex(a.day) - dayIndex(b.day))
      .map((d) => DAYS_MAP.get(d.day))
      .join(', '),
  ])
}

const getByMonthDayMessage = (byMonthDay?: number[]) => {
  if (!byMonthDay?.length) return ''
  const [day] = byMonthDay
  if (day === -1) return __(' on the last day')
  return __(' on the {0}', [getNthLabel(day)])
}

const getNthLabel = (n: number): string => {
  const suffixes = new Map<string, string>([
    ['1', 'st'],
    ['2', 'nd'],
    ['3', 'rd'],
  ])
  const suffix = suffixes.get(String(n)) ?? 'th'
  return `${n}${suffix}`
}

export const extractNameFromEmail = (email: string) =>
  isEmail(email)
    ? email
        .split('@')[0]
        .replace(/[._-]/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : email

const getRepeatFrequencyOptions = (interval: number) => [
  { label: interval === 1 ? __('Year') : __('Years'), value: 'yearly' },
  { label: interval === 1 ? __('Month') : __('Months'), value: 'monthly' },
  { label: interval === 1 ? __('Week') : __('Weeks'), value: 'weekly' },
  { label: interval === 1 ? __('Day') : __('Days'), value: 'daily' },
]

export const getRepeatMessage = (
  recurrenceRule: string | Partial<RecurrenceRule> | null | undefined,
): string => {
  if (!recurrenceRule || typeof recurrenceRule === 'string') return ''
  const interval = recurrenceRule.interval || 1
  const frequency = getRepeatFrequencyOptions(interval).find(
    (option) => option.value === recurrenceRule.frequency,
  )
  if (!frequency) return ''

  const message =
    interval === 1
      ? __('Every {0}', [frequency.label.toLowerCase()])
      : __('Every {0} {1}', [interval, frequency.label.toLowerCase()])

  const suffix =
    getByDayMessage(recurrenceRule.byDay) || getByMonthDayMessage(recurrenceRule.byMonthDay)

  const fullMessage = `${message}${suffix}`

  if (recurrenceRule.until)
    return __('{0} until {1}', [
      fullMessage,
      dayjs(recurrenceRule.until.replace(/Z$/, '')).format('D MMM YYYY'),
    ])
  if (recurrenceRule.count) return __('{0}, {1} times', [fullMessage, recurrenceRule.count])

  return fullMessage
}

export interface RecurrenceRule {
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval: number
  byDay?: { day: string; nthOfPeriod?: number }[]
  byMonthDay?: number[]
  until?: string
  count?: number
}

export interface EventAlert {
  type: string
  action?: string
  number?: number
  unit?: string
  direction?: number
  relative_to?: string
  date?: string
  time?: string
}

export const formatAlertPhrase = (alert: EventAlert) => {
  const action = alert.action === 'Email' ? __('Email') : __('Notification')

  if (alert.type === 'AbsoluteTrigger')
    return (
      `${action} ` +
      __('on {0} at {1}', [
        dayjs(alert.date).format('D MMM'),
        dayjs(`${alert.date}T${alert.time}`).format('h:mm a'),
      ])
    )

  const number = Math.abs(alert.number ?? 0)
  if (!number) return `${action} ${__('at time of event')}`

  const units = new Map<string, [string, string]>([
    ['weeks', [__('week'), __('weeks')]],
    ['days', [__('day'), __('days')]],
    ['hours', [__('hour'), __('hours')]],
    ['minutes', [__('minute'), __('minutes')]],
  ])

  const [singular, plural] = units.get(alert.unit ?? 'minutes') ?? units.get('minutes')!
  const unit = number === 1 ? singular : plural

  if (alert.relative_to === 'End')
    return (
      `${action} ` +
      (alert.direction === 1
        ? __('{0} {1} after end', [number, unit])
        : __('{0} {1} before end', [number, unit]))
    )

  return (
    `${action} ` +
    (alert.direction === 1
      ? __('{0} {1} after start', [number, unit])
      : __('{0} {1} before start', [number, unit]))
  )
}

export const weekSpanLabel = (start: string | Date, end: string | Date) => {
  const from = dayjs(start)
  const to = dayjs(end)
  return {
    label: `${from.format(to.isSame(from, 'month') ? 'D' : 'D MMM')} – ${to.format('D MMM')}`,
    year: to.format('YYYY'),
  }
}
