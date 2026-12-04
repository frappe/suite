import dayjs from '@/apps/calendar/utils/dayjs'
import { eventLastDay, eventStartLocal, isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { formEventFields, formStart, type OpenedOccurrence } from '@/apps/calendar/utils/eventWrite'
import type { RecurrenceRule } from '@/apps/calendar/utils/format'

export const TIME_OFF = 'time-off'

export const isTimeOff = (event: { keywords?: string[] | null } | null | undefined) =>
  !!event?.keywords?.includes(TIME_OFF)

export interface TimeOffEvent {
  start: string
  duration: string
  time_zone?: string | null
  show_without_time?: boolean | 0 | 1
  title?: string | null
  privacy?: string | null
  recurrence_rule?: RecurrenceRule | null
}

type Day = ReturnType<typeof dayjs>

const isWeekend = (day: Day) => day.day() === 0 || day.day() === 6

export interface TimeOffReturn {
  back: Day
  workingDays: number
}

export function timeOffReturn(event: TimeOffEvent): TimeOffReturn | null {
  if (!isAllDayEvent(event)) return null
  const start = eventStartLocal(event)
  const last = eventLastDay(start, event.duration, true) ?? start
  let back = last.add(1, 'day')
  while (isWeekend(back)) back = back.add(1, 'day')
  let workingDays = 0
  for (let day = start; !day.isAfter(last, 'day'); day = day.add(1, 'day'))
    if (!isWeekend(day)) workingDays += 1
  return { back, workingDays }
}

export interface TimeOffForm {
  title: string
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  isAllDay: boolean
  recurrence_rule: RecurrenceRule | { frequency?: never }
  privacy: string
}

export type TimeOffProblem = 'no-days' | 'no-calendar' | 'ends-before-start'

const asEvent = (form: TimeOffForm, calendarId: string, untitled: string) => ({
  ...form,
  title: form.title.trim() || untitled,
  calendar_ids: [calendarId],
  free_busy_status: 'Busy',
  alerts: [],
})

export function timeOffFormOf(event: TimeOffEvent): TimeOffForm {
  const isAllDay = isAllDayEvent(event)
  const start = eventStartLocal(event)
  const end = start.add(dayjs.duration(event.duration))
  const last = isAllDay ? end.subtract(1, 'day') : end
  return {
    title: event.title ?? '',
    startDate: start.format('YYYY-MM-DD'),
    startTime: isAllDay ? '09:00' : start.format('HH:mm'),
    endDate: (last.isBefore(start) ? start : last).format('YYYY-MM-DD'),
    endTime: isAllDay ? '17:00' : end.format('HH:mm'),
    isAllDay,
    recurrence_rule: event.recurrence_rule ?? {},
    privacy: event.privacy || 'Public',
  }
}

export function timeOffProblem(form: TimeOffForm, calendarId: string): TimeOffProblem | null {
  if (!form.startDate || !form.endDate) return 'no-days'
  if (!calendarId) return 'no-calendar'
  if (form.isAllDay) return form.endDate < form.startDate ? 'ends-before-start' : null
  const ends = dayjs(`${form.endDate}T${form.endTime}`)
  return ends.isAfter(formStart(form)) ? null : 'ends-before-start'
}

export const timeOffInput = (
  account: string,
  form: TimeOffForm,
  calendarId: string,
  untitled: string,
  occurrence?: OpenedOccurrence,
) => ({
  account,
  ...formEventFields(asEvent(form, calendarId, untitled), { occurrence, scope: 'series' }),
  keywords: [TIME_OFF],
  draft: false,
  send_scheduling_messages: false,
})
