import type { Dayjs } from 'dayjs'

import {
  formatClockTime,
  formatDateTime,
  fromLocalInput,
  isToday,
  userTimeZone,
} from '@/apps/mail/utils/datetime'
import dayjs from '@/apps/mail/utils/dayjs'
import { translate as __ } from '@/platform/translation'

export interface TimeChoice {
  label: string
  display: string
  value: string
}

const MORNING = 9
const EVENING = 18
const AFTERNOON = 15
const HOURS_LATER = 3
const LATEST = 21

const displayOf = (at: Dayjs, now: Dayjs) => {
  const days = at.startOf('day').diff(now.startOf('day'), 'day')
  if (days === 0) return at.format('h:mm A')
  if (days < 7) return at.format('ddd h:mm A')
  return at.format('ddd, MMM D, h:mm A')
}

export const timeChoice = (
  label: string,
  at: Dayjs,
  now: Dayjs = dayjs().tz(userTimeZone()),
): TimeChoice => ({
  label,
  display: displayOf(at, now),
  value: fromLocalInput(at.format('YYYY-MM-DDTHH:mm')),
})

export const returnedReason = (noReply: boolean) =>
  noReply ? __('No reply yet') : __('From snooze')

export const returnedStrip = (
  noReply: boolean,
  snoozedAt?: string | null,
  returnedAt?: string | null,
  lastSentAt?: string | null,
  now: Date = new Date(),
) => {
  const day = (at: string) => formatDateTime(at, 'ddd, MMM D')
  if (noReply) {
    if (!lastSentAt) return { text: returnedReason(true) }
    const since = isToday(lastSentAt, now) ? formatClockTime(lastSentAt) : day(lastSentAt)
    return { text: __('No reply since {0}', [since]) }
  }
  if (!snoozedAt || !returnedAt) return { text: returnedReason(false) }
  return {
    text: __('Back on {0} at {1}', [day(returnedAt), formatDateTime(returnedAt, 'h:mm A')]),
    detail: __('Snoozed on {0}', [day(snoozedAt)]),
  }
}

export const snoozedMessage = (count: number, until: string) => {
  const at = formatDateTime(until, 'ddd, MMM D, h:mm A')
  return count > 1
    ? __('Conversations snoozed until {0}', [at])
    : __('Conversation snoozed until {0}', [at])
}

const morningOf = (day: Dayjs) => day.hour(MORNING).minute(0).second(0)

const laterToday = (now: Dayjs): Dayjs | null => {
  if (now.hour() < AFTERNOON) return now.hour(EVENING).minute(0).second(0)
  const later = now.add(HOURS_LATER, 'hour')
  const onTheHour = later.minute() || later.second() ? later.startOf('hour').add(1, 'hour') : later
  return onTheHour.isAfter(now.hour(LATEST).minute(0).second(0)) ? null : onTheHour
}

export const snoozeChoices = (now: Dayjs = dayjs().tz(userTimeZone())): TimeChoice[] => {
  const later = laterToday(now)
  const weekday = now.day()
  return [
    later ? timeChoice(__('Later today'), later, now) : null,
    timeChoice(__('Tomorrow'), morningOf(now.add(1, 'day')), now),
    weekday >= 1 && weekday <= 3
      ? timeChoice(__('Later this week'), morningOf(now.add(2, 'day')), now)
      : null,
    weekday !== 0 ? timeChoice(__('Next week'), morningOf(now.add(8 - weekday, 'day')), now) : null,
  ].filter((choice): choice is TimeChoice => !!choice)
}

export const reminderChoices = (now: Dayjs = dayjs().tz(userTimeZone())): TimeChoice[] => [
  timeChoice(__('Tomorrow'), morningOf(now.add(1, 'day')), now),
  timeChoice(__('In 3 days'), morningOf(now.add(3, 'day')), now),
  timeChoice(__('In a week'), morningOf(now.add(7, 'day')), now),
  timeChoice(__('In 2 weeks'), morningOf(now.add(14, 'day')), now),
]
