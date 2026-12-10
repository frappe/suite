import type { InputOf } from '@/api'
import type { api } from '@/apps/calendar/client/api'
import {
  fromEventZone,
  fromWallClock,
  inUserTimeZone,
  shiftedMasterStart,
} from '@/apps/calendar/utils/datetime'
import dayjs from '@/apps/calendar/utils/dayjs'
import type { RecurrenceRule } from '@/apps/calendar/utils/format'
import { reanchoredRule } from '@/apps/calendar/utils/recurrence'
import type { RecurringScope } from '@/apps/calendar/utils/recurringScope'
import { userTimeZone } from '@/platform/time-zone'

export type EventFields = Omit<
  InputOf<typeof api.events.create>,
  'account' | 'send_scheduling_messages'
>

export type FormAlert =
  | { type: 'AbsoluteTrigger'; action: string; date: string; time: string }
  | {
      type: 'OffsetTrigger'
      action: string
      number: number
      unit: string
      direction: number
      relative_to?: string
    }

export interface FormParticipant {
  email: string
  [key: string]: unknown
}

export interface EventForm {
  title?: string
  organizer?: string
  calendar_ids?: string[]
  isAllDay?: boolean
  startDate?: string
  startTime?: string
  endDate?: string
  endTime?: string
  recurrence_rule?: RecurrenceRule | { frequency?: never }
  privacy?: string
  free_busy_status?: string
  description?: string
  locations?: string[]
  links?: Record<string, unknown>[]
  participants?: FormParticipant[]
  alerts?: FormAlert[]
  followsDefaults?: boolean
}

export interface OpenedOccurrence {
  start: string
  time_zone?: string | null
  isAllDay?: boolean
  recurrence_id?: string | null
  master_start?: string
}

export const occurrenceStart = (occurrence: OpenedOccurrence) =>
  occurrence.isAllDay
    ? dayjs(occurrence.start)
    : fromEventZone(occurrence.start, occurrence.time_zone)

export const formStart = (form: EventForm) =>
  dayjs(`${form.startDate}T${form.isAllDay ? '00:00' : form.startTime}`)

export const DEFAULT_DURATION_MINUTES = 60

/** The alert a new event starts with: 9 am on the day for an all-day event, else 10 minutes before. */
export const defaultAlert = (isAllDay: boolean, startDate: string): FormAlert =>
  isAllDay
    ? { type: 'AbsoluteTrigger', action: 'Display', date: startDate, time: '09:00' }
    : {
        type: 'OffsetTrigger',
        action: 'Display',
        number: 10,
        unit: 'minutes',
        direction: -1,
        relative_to: 'Start',
      }

export function endFollowingStart(
  form: EventForm,
  previous: { date: string; time?: string },
): Pick<EventForm, 'endDate' | 'endTime'> | null {
  if (form.isAllDay) {
    const days = dayjs(form.endDate).diff(dayjs(previous.date), 'day')
    return {
      endDate: dayjs(form.startDate).add(Math.max(days, 0), 'day').format('YYYY-MM-DD'),
      endTime: form.endTime,
    }
  }
  const start = dayjs(`${form.startDate}T${form.startTime}`)
  if (!start.isValid()) return null
  const gap = dayjs(`${form.endDate}T${form.endTime}`).diff(
    dayjs(`${previous.date}T${previous.time}`),
    'minute',
  )
  const end = start.add(gap > 0 ? gap : DEFAULT_DURATION_MINUTES, 'minute')
  return { endDate: end.format('YYYY-MM-DD'), endTime: end.format('HH:mm') }
}

export function startBeforeEnd(form: EventForm): Pick<EventForm, 'startDate' | 'startTime'> | null {
  if (!form.startDate || !form.endDate) return null
  if (form.isAllDay) return form.endDate < form.startDate ? { startDate: form.endDate } : null
  const end = dayjs(`${form.endDate}T${form.endTime}`)
  if (!end.isValid() || end.isAfter(formStart(form))) return null
  const start = end.subtract(DEFAULT_DURATION_MINUTES, 'minute')
  return { startDate: start.format('YYYY-MM-DD'), startTime: start.format('HH:mm') }
}

const formDuration = (form: EventForm) => {
  if (form.isAllDay) {
    const days = dayjs(form.endDate).diff(dayjs(form.startDate), 'day') + 1
    return dayjs.duration({ days }).toISOString()
  }
  const start = dayjs(`${form.startDate}T${form.startTime}`)
  const end = dayjs(`${form.endDate}T${form.endTime}`)
  const diff = dayjs.duration(end.diff(start))
  return dayjs
    .duration({ hours: Math.floor(diff.asHours()), minutes: diff.minutes() })
    .toISOString()
}

const alertFields = (alert: FormAlert) =>
  alert.type === 'AbsoluteTrigger'
    ? { action: alert.action, type: alert.type, when: fromWallClock(`${alert.date}T${alert.time}`) }
    : {
        action: alert.action,
        type: alert.type,
        offset: dayjs.duration({ [alert.unit]: alert.number * alert.direction }).toISOString(),
        relative_to: alert.relative_to,
      }

export function formEventFields(
  form: EventForm,
  { occurrence, scope }: { occurrence?: OpenedOccurrence; scope: RecurringScope },
): EventFields {
  const startsAt = formStart(form)
  const fields: EventFields = {
    organizer: form.organizer,
    start: startsAt.format('YYYY-MM-DD[T]HH:mm:ss'),
    duration: formDuration(form),
    show_without_time: !!form.isAllDay,
  }
  if (form.title) fields.title = form.title
  if (form.calendar_ids?.length) fields.calendar_ids = form.calendar_ids
  fields.time_zone = userTimeZone()

  if (occurrence?.recurrence_id && scope === 'series') {
    fields.start = occurrence.master_start
      ? shiftedMasterStart(occurrence.master_start, occurrenceStart(occurrence), startsAt)
      : occurrence.master_start
    fields.time_zone = occurrence.time_zone || fields.time_zone
  }
  const rule = form.recurrence_rule
  if (rule?.frequency) fields.recurrence_rule = { ...anchored(rule, fields, occurrence, scope) }
  if (form.privacy) fields.privacy = form.privacy
  if (form.free_busy_status) fields.free_busy_status = form.free_busy_status
  if (form.description) fields.description = form.description
  const locations = form.locations?.filter((name) => name?.trim())
  if (locations?.length) fields.locations = locations.map((name) => ({ name }))
  if (form.links?.length) fields.links = form.links
  if (form.participants?.length) fields.participants = form.participants
  if (form.alerts?.length) fields.alerts = form.alerts.map(alertFields)
  else if (form.followsDefaults) fields.use_default_alerts = true
  else fields.alerts = []
  return fields
}

function anchored(
  rule: RecurrenceRule,
  fields: EventFields,
  occurrence: OpenedOccurrence | undefined,
  scope: RecurringScope,
): RecurrenceRule {
  if (!occurrence?.recurrence_id) return rule
  const anchorWas =
    scope === 'following' ? occurrenceStart(occurrence) : dayjs(occurrence.master_start)
  const start = dayjs(fields.start)
  return anchorWas.isValid() && !anchorWas.isSame(start, 'day')
    ? reanchoredRule(rule, anchorWas, start)
    : rule
}

export interface GridEvent {
  organizer?: string
  calendars?: { calendar_id: string }[]
  status?: string
  draft?: number | boolean
  title?: string
  start?: string
  duration?: string
  time_zone?: string
  recurrence_rule?: string | Record<string, unknown> | null
  show_without_time?: number | boolean
  privacy?: string
  free_busy_status?: string
  description?: string
  locations?: { uid?: string; _name?: string }[]
  links?: Record<string, unknown>[]
  participants?: Record<string, unknown>[]
  alerts?: Record<string, unknown>[]
  use_default_alerts?: number | boolean
}

export function gridEventFields(event: GridEvent): EventFields {
  const rule = event.recurrence_rule
  return {
    organizer: event.organizer,
    calendar_ids: event.calendars?.map((calendar) => calendar.calendar_id),
    status: event.status,
    draft: !!event.draft,
    title: event.title,
    start: event.start,
    duration: event.duration,
    time_zone: event.time_zone,
    recurrence_rule: typeof rule === 'string' ? JSON.parse(rule) : rule,
    show_without_time: !!event.show_without_time,
    privacy: event.privacy,
    free_busy_status: event.free_busy_status,
    description: event.description,
    locations: event.locations?.map((location) => ({ uid: location.uid, name: location._name })),
    links: event.links,
    participants: event.participants,
    alerts: event.alerts,
    use_default_alerts: !!event.use_default_alerts,
  }
}

/** A saved alert as the form edits it: an offset in one unit, or a date and time. */
export function parseAlert(alert: {
  type: string
  action: string
  when?: string
  offset?: string
  relative_to?: string
}): FormAlert {
  if (alert.type === 'AbsoluteTrigger') {
    const when = inUserTimeZone(alert.when ?? '')
    return {
      type: 'AbsoluteTrigger',
      action: alert.action,
      date: when.format('YYYY-MM-DD'),
      time: when.format('HH:mm'),
    }
  }
  const offset = alert.offset ?? 'PT0S'
  const parts = dayjs.duration(offset) as unknown as { $d: Record<string, number> }
  const unit = ['weeks', 'days', 'hours', 'minutes'].find((name) => parts.$d[name]) ?? 'minutes'
  return {
    type: 'OffsetTrigger',
    action: alert.action,
    number: Math.abs(parts.$d[unit] ?? 0),
    unit,
    direction: offset.startsWith('-') ? -1 : 1,
    relative_to: alert.relative_to,
  }
}

/** The fields whose value differs between two writes, with the time zone kept beside a new start. */
export function changedFields(
  current: Record<string, unknown>,
  original: Record<string, unknown>,
): Record<string, unknown> {
  const keys = new Set([...Object.keys(current), ...Object.keys(original)])
  const changed = Object.fromEntries(
    [...keys].flatMap((key) =>
      JSON.stringify(current[key]) !== JSON.stringify(original[key]) ? [[key, current[key]]] : [],
    ),
  )
  if ('start' in changed && !('time_zone' in changed)) changed.time_zone = current.time_zone
  if ('alerts' in changed) changed.use_default_alerts = false
  return changed
}

/**
 * A change to one occurrence: no calendar move, and a timed start given in the series' own zone.
 */
export function instancePatch(
  changed: Record<string, unknown>,
  { eventZone, isAllDay }: { eventZone?: string | null; isAllDay?: boolean },
): Record<string, unknown> {
  const { time_zone: zone, calendar_ids: _, ...rest } = changed
  if (!('start' in rest) || !eventZone || isAllDay) return rest
  return {
    ...rest,
    start: dayjs
      .tz(String(rest.start), String(zone || userTimeZone()))
      .tz(eventZone)
      .format('YYYY-MM-DD[T]HH:mm:ss'),
  }
}
