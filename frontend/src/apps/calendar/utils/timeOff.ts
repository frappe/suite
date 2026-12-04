import dayjs from '@/apps/calendar/utils/dayjs'
import { eventLastDay, eventStartLocal, isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { formEventFields, formStart } from '@/apps/calendar/utils/eventWrite'

export const TIME_OFF = 'time-off'

export const isTimeOff = (event: { keywords?: string[] | null } | null | undefined) =>
  !!event?.keywords?.includes(TIME_OFF)

export interface TimeOffEvent {
  start: string
  duration: string
  time_zone?: string | null
  show_without_time?: boolean | 0 | 1
}

type Day = ReturnType<typeof dayjs>

const isWeekend = (day: Day) => day.day() === 0 || day.day() === 6

export interface TimeOffReturn {
  back: Day
  workingDays: number
}

/** When the person is back from whole days off: the first weekday after them. Working days are
 * Monday to Friday. Part of a day has no return, as its end time says it. */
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
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  isAllDay: boolean
}

export type TimeOffProblem = 'no-days' | 'no-calendar' | 'ends-before-start'

const asEvent = (form: TimeOffForm, calendarId: string, title: string) => ({
  ...form,
  title,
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
    startDate: start.format('YYYY-MM-DD'),
    startTime: isAllDay ? '09:00' : start.format('HH:mm'),
    endDate: (last.isBefore(start) ? start : last).format('YYYY-MM-DD'),
    endTime: isAllDay ? '17:00' : end.format('HH:mm'),
    isAllDay,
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
  title: string,
) => ({
  account,
  ...formEventFields(asEvent(form, calendarId, title), { scope: 'series' }),
  keywords: [TIME_OFF],
  draft: false,
  send_scheduling_messages: false,
})
