import { computed, reactive, watch } from 'vue'

import { utcDayEnd, utcDayStart } from '@/apps/calendar/utils/datetime'

export interface CalendarSearchFilter {
  calendar: string
  attendee: string
  organizer: string
  after: string
  before: string
}

export interface CalendarFilterBadge {
  key: keyof CalendarSearchFilter
  label: string
  value: string
}

const FIELDS: { key: keyof CalendarSearchFilter; label: string }[] = [
  { key: 'calendar', label: 'Calendar' },
  { key: 'attendee', label: 'Attendee' },
  { key: 'organizer', label: 'Organiser' },
  { key: 'after', label: 'From' },
  { key: 'before', label: 'To' },
]

const emptyFilter = (): CalendarSearchFilter => ({
  calendar: '',
  attendee: '',
  organizer: '',
  after: '',
  before: '',
})

export function useCalendarSearchFilters() {
  const filter = reactive<CalendarSearchFilter>(emptyFilter())

  watch(
    () => filter.after,
    (after) => {
      if (after && !filter.before) filter.before = after
    },
    { flush: 'sync' },
  )

  watch(
    () => filter.before,
    (before) => {
      if (before && !filter.after) filter.after = before
    },
    { flush: 'sync' },
  )

  const reset = () => Object.assign(filter, emptyFilter())

  const removeFilter = (key: keyof CalendarSearchFilter) => {
    filter[key] = ''
  }

  const setFields = () => FIELDS.filter(({ key }) => filter[key].trim())

  const badges = (calendarLabel: (value: string) => string): CalendarFilterBadge[] =>
    setFields().map(({ key, label }) => ({
      key,
      label,
      value: key === 'calendar' ? calendarLabel(filter.calendar) : filter[key].trim(),
    }))

  const params = computed(() => ({
    calendar: filter.calendar || undefined,
    attendee: filter.attendee.trim() || undefined,
    organizer: filter.organizer.trim() || undefined,
    after: filter.after ? utcDayStart(filter.after) : undefined,
    before: filter.before ? utcDayEnd(filter.before) : undefined,
  }))

  const isNarrowed = computed(() => setFields().length > 0)

  return { filter, badges, params, isNarrowed, removeFilter, reset }
}
