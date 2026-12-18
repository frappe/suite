import { eventSpan, overlaps } from '@/apps/calendar/utils/availability'
import dayjs from '@/apps/calendar/utils/dayjs'
import type { Effects } from '@/platform/server-state'

type Fields = Record<string, unknown>

const EVENT_READERS = [
  'calendar.get_calendar_events_with_shared',
  'calendar.calendar.get_calendar_events',
  'calendar.search_calendar_events_with_shared',
]
const STORED_AS_SENT = ['title', 'start', 'duration', 'time_zone', 'description']
const READ_BACK_TITLED = ['status', 'privacy', 'free_busy_status']

const isFields = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
const repeats = (rule: unknown) => isFields(rule) && !!rule.frequency
const picked = (source: Fields, keys: readonly string[]): Fields =>
  Object.fromEntries(keys.flatMap((key) => (key in source ? [[key, source[key]]] : [])))
const titled = (value: unknown) => {
  const word = text(value)?.toLowerCase()
  return word ? word[0].toUpperCase() + word.slice(1) : value
}

const inWindow = (event: Fields, query: unknown) => {
  const start = text(event.start)
  if (!isFields(query) || !start) return true
  const from = text(query.from_date)
  const to = text(query.to_date)
  const zone = text(query.time_zone)
  if (!from || !to || !zone) return true
  const span = eventSpan(
    {
      account: '',
      start,
      duration: text(event.duration),
      time_zone: text(event.time_zone),
      show_without_time: !!event.show_without_time,
    },
    zone,
  )
  return overlaps(span, { start: dayjs(from), end: dayjs(to) })
}

const changed =
  (
    matches: (event: Fields, input: Fields) => boolean,
    change: (input: Fields, event: Fields) => Fields | null | undefined,
  ) =>
  (input: unknown, query: unknown, data: unknown) => {
    if (!isFields(input) || !Array.isArray(data)) return undefined
    let hit = false
    let known = true
    const events = data.flatMap((event: unknown) => {
      if (!isFields(event) || !matches(event, input)) return [event]
      hit = true
      const fields = change(input, event)
      if (fields === undefined) known = false
      if (!fields) return []
      const moved = { ...event, ...fields }
      return inWindow(moved, query) ? [moved] : []
    })
    return hit && known ? events : undefined
  }

const oneOff = (event: Fields, input: Fields) =>
  event.account === input.account &&
  (event.master_id ?? event.id) === input.id &&
  !event.recurrence_id &&
  !repeats(event.recurrence_rule)

const keptLocations = (locations: unknown) =>
  Array.isArray(locations) && locations.every((place) => isFields(place) && text(place.uid))

const rewritten = (input: Fields, event: Fields): Fields | undefined => {
  if (repeats(input.recurrence_rule)) return undefined
  if ('show_without_time' in input && !!input.show_without_time !== !!event.show_without_time)
    return undefined
  const fields = picked(input, STORED_AS_SENT)
  for (const key of READ_BACK_TITLED) if (text(input[key])) fields[key] = titled(input[key])
  if (keptLocations(input.locations)) fields.locations = input.locations
  if ('master_start' in event && 'start' in fields) fields.master_start = fields.start
  if ('master_duration' in event && 'duration' in fields) fields.master_duration = fields.duration
  return fields
}

const occurrence = (event: Fields, input: Fields) =>
  event.account === input.account &&
  event.master_id === input.master_id &&
  event.recurrence_id === input.recurrence_id

const rescheduled = (input: Fields): Fields | undefined => {
  const fields = isFields(input.patch) ? picked(input.patch, ['start', 'duration']) : {}
  return Object.keys(fields).length ? fields : undefined
}

const deleted = (event: Fields, input: Fields) => {
  const ids = Array.isArray(input.ids) ? input.ids : []
  return (
    event.account === input.account && (ids.includes(event.id) || ids.includes(event.master_id))
  )
}

export const optimisticEventReads = {
  update_calendar_event: { references: EVENT_READERS, update: changed(oneOff, rewritten) },
  update_calendar_event_instance: {
    references: EVENT_READERS,
    update: changed(occurrence, rescheduled),
  },
  delete_calendar_events: { references: EVENT_READERS, update: changed(deleted, () => null) },
  delete_calendar_event_instance: {
    references: EVENT_READERS,
    update: changed(occurrence, () => null),
  },
} satisfies Record<string, NonNullable<Effects['optimisticReads']>>

const calendarEdit = (input: Fields): Fields | undefined => {
  const fields: Fields = {}
  if (typeof input.name === 'string') {
    const name = input.name.trim()
    if (!name) return undefined
    fields._name = name
  }
  if (typeof input.color === 'string') fields.color = input.color || null
  if (typeof input.visible === 'boolean') fields.visible = input.visible ? 1 : 0
  if (input.default) fields.default = 1
  return fields
}

const editedCalendars = (input: unknown, _query: unknown, data: unknown) => {
  if (!isFields(input) || !Array.isArray(data)) return undefined
  const fields = calendarEdit(input)
  const edited = (row: unknown): row is Fields =>
    isFields(row) && row.account === input.account && row.id === input.id
  if (!fields || !data.some(edited)) return undefined
  return data.map((row: unknown) => {
    if (edited(row)) return { ...row, ...fields }
    if (input.default && isFields(row) && row.account === input.account && row.default)
      return { ...row, default: 0 }
    return row
  })
}

export const optimisticCalendarReads = {
  edit_calendar: {
    references: ['calendar.get_calendars_with_shared'],
    update: editedCalendars,
  },
} satisfies Record<string, NonNullable<Effects['optimisticReads']>>
