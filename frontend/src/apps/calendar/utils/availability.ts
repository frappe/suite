import dayjs from '@/apps/calendar/utils/dayjs'
import { isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { userTimeZone } from '@/platform/time-zone'

type Dayjs = ReturnType<typeof dayjs>

export interface Span {
  start: Dayjs
  end: Dayjs
}

export interface BusyCandidate {
  uid?: string | null
  account: string
  start: string
  duration?: string | null
  time_zone?: string | null
  show_without_time?: boolean | 0 | 1 | null
  status?: string | null
  free_busy_status?: string | null
  organizer?: string | null
  participants?: { email?: string | null; participation_status?: string | null }[] | null
  calendars?: { calendar: string }[] | null
}

export type InviteeStatus = 'busy' | 'away'

export interface AvailabilityCalendar {
  name: string
  include_in_availability?: 'All' | 'Attending' | 'None'
}

export interface FormTimes {
  isAllDay?: boolean
  startDate?: string
  startTime?: string
  endDate?: string
  endTime?: string
}

const address = (email?: string | null) => (email ?? '').replace(/^mailto:/i, '').toLowerCase()

export function formSpan(form: FormTimes, zone = userTimeZone()): Span | null {
  if (!form.startDate || !form.endDate) return null
  if (form.isAllDay) {
    const start = dayjs.tz(form.startDate, zone)
    const end = dayjs.tz(form.endDate, zone).add(1, 'day')
    return start.isValid() && end.isAfter(start) ? { start, end } : null
  }
  if (!form.startTime || !form.endTime) return null
  const start = dayjs.tz(`${form.startDate}T${form.startTime}`, zone)
  const end = dayjs.tz(`${form.endDate}T${form.endTime}`, zone)
  return start.isValid() && end.isAfter(start) ? { start, end } : null
}

export function eventSpan(event: BusyCandidate, zone = userTimeZone()): Span {
  const allDay = isAllDayEvent({ ...event, show_without_time: !!event.show_without_time })
  const wallClock = allDay ? event.start.slice(0, 10) : event.start
  const start = dayjs.tz(wallClock, allDay || !event.time_zone ? zone : event.time_zone)
  return { start, end: start.add(dayjs.duration(event.duration || 'PT0S')) }
}

export const overlaps = (a: Span, b: Span) =>
  a.start.valueOf() < b.end.valueOf() && b.start.valueOf() < a.end.valueOf()

const isOn = (event: BusyCandidate, emails: Set<string>) =>
  emails.has(address(event.organizer)) ||
  !!event.participants?.some((p) => emails.has(address(p.email)))

const declinedBy = (event: BusyCandidate, emails: Set<string>) =>
  !!event.participants?.some(
    (p) => p.participation_status === 'DECLINED' && emails.has(address(p.email)),
  )

function countedByCalendar(
  event: BusyCandidate,
  calendars: Map<string, AvailabilityCalendar>,
  emails: Set<string>,
) {
  const rules = (event.calendars ?? []).map(
    (cal) => calendars.get(cal.calendar)?.include_in_availability ?? 'All',
  )
  if (!rules.length || rules.includes('All')) return true
  if (!rules.includes('Attending')) return false
  return !event.participants?.length || isOn(event, emails)
}

export interface OwnBusyContext {
  account: string
  ownEmails: string[]
  calendars: AvailabilityCalendar[]
  uid?: string | null
}

export function makesBusy(event: BusyCandidate, context: OwnBusyContext): boolean {
  const emails = new Set(context.ownEmails.map(address))
  const calendars = new Map(context.calendars.map((cal) => [cal.name, cal]))
  if (event.account !== context.account) return false
  if (context.uid && event.uid === context.uid) return false
  if (event.status === 'Cancelled') return false
  if (event.free_busy_status === 'Free') return false
  if (declinedBy(event, emails)) return false
  return countedByCalendar(event, calendars, emails)
}

export function ownConflicts<T extends BusyCandidate>(
  events: T[],
  span: Span,
  context: OwnBusyContext,
  zone = userTimeZone(),
): T[] {
  const found = events.flatMap((event) => {
    const at = eventSpan(event, zone)
    return overlaps(at, span) && makesBusy(event, context) ? [{ event, at }] : []
  })
  found.sort((a, b) => a.at.start.valueOf() - b.at.start.valueOf())
  return found.map(({ event }) => event)
}

export function daysAwayIn<T extends BusyCandidate>(
  events: T[],
  span: Span,
  zone = userTimeZone(),
): T[] {
  const found = events.flatMap((event) => {
    const at = eventSpan(event, zone)
    return event.status !== 'Cancelled' && overlaps(at, span) ? [{ event, at }] : []
  })
  found.sort((a, b) => a.at.start.valueOf() - b.at.start.valueOf())
  return found.map(({ event }) => event)
}

export const defaultFreeBusy = (isAllDay?: boolean) => (isAllDay ? 'Free' : 'Busy')
