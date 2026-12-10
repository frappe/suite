import { refDebounced } from '@vueuse/core'
import { computed } from 'vue'

import { api, useQuery } from '@/api'
import type { GetParticipantAvailabilityInput } from '@/apps/calendar/client/generated'
import {
  daysAwayIn,
  eventSpan,
  ownConflicts,
  type AvailabilityCalendar,
  type BusyCandidate,
  type InviteeStatus,
  type Span,
} from '@/apps/calendar/utils/availability'
import { utcDayEnd, utcDayStart } from '@/apps/calendar/utils/datetime'
import { isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { useFrappeAccount } from '@/platform/frappe-account'
import { userTimeZone } from '@/platform/time-zone'

export interface AvailabilitySource {
  span: () => Span | null
  account: () => string | undefined
  uid: () => string | undefined
  calendars: () => AvailabilityCalendar[] | undefined
  ownEmails: () => string[]
}

export function useAvailability(source: AvailabilitySource) {
  const span = computed(() => source.span())

  const days = computed(() => {
    if (!source.account() || !span.value) return false
    const zone = userTimeZone()
    return {
      from: span.value.start.tz(zone).format('YYYY-MM-DD'),
      to: span.value.end.subtract(1, 'ms').tz(zone).format('YYYY-MM-DD'),
    }
  })
  const ownWindow = computed(() => {
    const account = source.account()
    if (!account || !days.value) return false
    return {
      account,
      from_date: utcDayStart(days.value.from),
      to_date: utcDayEnd(days.value.to),
      time_zone: userTimeZone(),
    }
  })
  const ownEvents = useQuery(api.calendar.events.window, () => ownWindow.value)
  const { connectedAs } = useFrappeAccount()
  const daysAway = useQuery(
    api.calendar.frappeAccount.events,
    () => !!connectedAs.value && days.value,
  )

  const conflicts = computed(() => {
    const account = source.account()
    if (!account || !span.value) return []
    const away = daysAwayIn(daysAway.data ?? [], span.value)
    if (!ownEvents.data) return away
    return [
      ...away,
      ...ownConflicts(ownEvents.data, span.value, {
        account,
        ownEmails: source.ownEmails(),
        calendars: source.calendars() ?? [],
        uid: source.uid(),
      }),
    ]
  })

  return { conflicts }
}

const MAX_PEOPLE = 20
const MAX_SPAN_DAYS = 14
const UTC = 'YYYY-MM-DDTHH:mm:ss[Z]'

export interface InviteeSource {
  span: () => Span | null
  account: () => string | undefined
  uid: () => string | undefined
  emails: () => string[]
  ownEmails: () => string[]
}

export function useInviteeStatus(source: InviteeSource) {
  const lookup = computed(() => {
    const account = source.account()
    const span = source.span()
    if (!account || !span || span.end.diff(span.start, 'day', true) > MAX_SPAN_DAYS) return ''
    const own = new Set(source.ownEmails().map((email) => email.toLowerCase()))
    const emails = [
      ...new Set(source.emails().map((email) => email.replace(/^mailto:/i, '').toLowerCase())),
    ].filter((email) => email && !own.has(email))
    if (!emails.length || emails.length > MAX_PEOPLE) return ''
    const query: GetParticipantAvailabilityInput = {
      account,
      emails: emails.sort(),
      utc_start: span.start.utc().format(UTC),
      utc_end: span.end.utc().format(UTC),
    }
    const uid = source.uid()
    if (uid) query.uid = uid
    return JSON.stringify(query)
  })
  const settled = refDebounced(lookup, 500)
  const answer = useQuery(api.calendar.availability.participants, () =>
    settled.value && settled.value === lookup.value ? JSON.parse(settled.value) : false,
  )

  return computed<Record<string, InviteeStatus>>(() =>
    settled.value && settled.value === lookup.value && answer.data
      ? Object.fromEntries(
          answer.data
            .filter((person) => person.busy)
            .map((person) => [person.email, person.away ? 'away' : 'busy']),
        )
      : {},
  )
}

export function conflictWhen(event: BusyCandidate) {
  if (isAllDayEvent({ ...event, show_without_time: !!event.show_without_time }))
    return __('all day')
  const span = eventSpan(event)
  const start = span.start.tz(userTimeZone())
  const end = span.end.tz(userTimeZone())
  const format = start.isSame(end, 'day') ? 'h:mm A' : 'MMM D, h:mm A'
  return `${start.format(format)} – ${end.format(format)}`
}
