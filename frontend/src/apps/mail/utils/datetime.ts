import { createSharedComposable, useNow } from '@vueuse/core'

import { userStore } from '@/apps/mail/stores/user'
import dayjs from '@/apps/mail/utils/dayjs'
import { userTimeZone } from '@/platform/time-zone'

const LOCAL_INPUT_FORMAT = 'YYYY-MM-DDTHH:mm'
const UTC_FORMAT = 'YYYY-MM-DDTHH:mm:ss[Z]'

export { userTimeZone }

export const inUserTimeZone = (value: string) => dayjs.utc(value).tz(userTimeZone())

export const formatDateTime = (value?: string | null, format = 'MMM D YYYY, h:mm A'): string =>
  value ? inUserTimeZone(value).format(format) : ''

export const useMinuteClock = createSharedComposable(() => useNow({ interval: 60_000 }))

export const isToday = (value: string, now: Date = new Date()): boolean =>
  inUserTimeZone(value).isSame(dayjs(now).tz(userTimeZone()), 'day')

export const formatMessageTime = (value: string, now: Date = new Date()): string => {
  const at = inUserTimeZone(value)
  const today = dayjs(now).tz(userTimeZone())
  const time = at.format('h:mm A')
  if (at.isSame(today, 'day')) return time
  if (at.isSame(today.subtract(1, 'day'), 'day')) return __('Yesterday, {0}', [time])
  return at.format(at.isSame(today, 'year') ? 'D MMM, h:mm A' : 'D MMM YYYY, h:mm A')
}

export const formatListTime = (value: string, now: Date = new Date()): string => {
  const at = inUserTimeZone(value)
  const today = dayjs(now).tz(userTimeZone())
  if (at.isSame(today, 'day')) return at.format('h:mm A')
  if (at.isSame(today.subtract(1, 'day'), 'day')) return __('Yesterday')
  return at.format(at.isSame(today, 'year') ? 'D MMM' : 'D MMM YYYY')
}

export const describeReminderTime = (value: string, now: Date = new Date()): string => {
  const at = inUserTimeZone(value)
  return __('Reminder set for {0}', [at.format(isToday(value, now) ? 'h:mm A' : 'MMM D, h:mm A')])
}

export const formatClockTime = (value: string): string => inUserTimeZone(value).format('h:mm A')

export const formatFullDateTime = (value: string): string => {
  const at = inUserTimeZone(value)
  return __('{0} at {1}', [at.format('dddd, D MMMM YYYY'), at.format('h:mm A')])
}

export const fromNow = (value?: string | null): string => (value ? dayjs.utc(value).fromNow() : '')

export const toLocalInput = (value?: string | null): string =>
  value ? inUserTimeZone(value).format(LOCAL_INPUT_FORMAT) : ''

export const fromLocalInput = (value?: string | null): string =>
  value ? dayjs.tz(value, userTimeZone()).utc().format(UTC_FORMAT) : ''

export const systemTimeZone = (): string => {
  const { userResource } = userStore()
  return userResource.data?.system_time_zone || dayjs.tz.guess()
}

export const formatSystemDateTime = (
  value?: string | null,
  format = 'MMM D YYYY, h:mm A',
): string => (value ? dayjs.tz(value, systemTimeZone()).tz(userTimeZone()).format(format) : '')

export const toSystemDateTime = (value?: string | null): string =>
  value ? dayjs.tz(value, userTimeZone()).tz(systemTimeZone()).format('YYYY-MM-DD HH:mm:ss') : ''

export const utcDayStart = (date?: string | null): string =>
  date ? dayjs.tz(date, userTimeZone()).startOf('day').utc().format(UTC_FORMAT) : ''

export const utcDayEnd = (date?: string | null): string =>
  date ? dayjs.tz(date, userTimeZone()).endOf('day').utc().format(UTC_FORMAT) : ''

export const utcNow = (): string => dayjs.utc().format(UTC_FORMAT)

export const utcFromNow = (amount: number, unit: 'day' | 'hour' | 'minute'): string =>
  dayjs.utc().add(amount, unit).format(UTC_FORMAT)
