import type { api, InputOf, OutputOf } from '@/api'
import dayjs from '@/apps/calendar/utils/dayjs'
import { translate as __ } from '@/platform/translation'

export type HostedBookingPage = OutputOf<typeof api.calendar.bookingPages.list>[number]

export type HostedBooking = OutputOf<typeof api.calendar.bookingPages.bookings>[number]
type BookingPageSettings = InputOf<typeof api.calendar.bookingPages.create>
export type SlotInterval = HostedBookingPage['slot_interval']
type MeetChoice = HostedBookingPage['meet']
export type QuestionKind = HostedBookingPage['questions'][number]['kind']

export interface QuestionDraft {
  id?: string
  label: string
  kind: QuestionKind
  required: boolean
}

export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const
export type Weekday = (typeof WEEKDAYS)[number]

export interface HoursRange {
  start: string
  end: string
}

export interface BookingPageDraft {
  title: string
  slug: string
  description: string
  event_title: string
  length: number
  slot_interval: SlotInterval
  buffer: number
  minimum_notice: number
  days_ahead: number
  time_zone: string
  hours: Record<Weekday, HoursRange[]>
  questions: QuestionDraft[]
  meet: MeetChoice
  meet_room: string | null
  verify_email: boolean
  calendar: string
}

const MAX_SLUG = 80
const MIN_LENGTH = 5

export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG)
    .replace(/-+$/, '')
}

function week(ranges: (day: Weekday) => HoursRange[]): Record<Weekday, HoursRange[]> {
  return {
    Monday: ranges('Monday'),
    Tuesday: ranges('Tuesday'),
    Wednesday: ranges('Wednesday'),
    Thursday: ranges('Thursday'),
    Friday: ranges('Friday'),
    Saturday: ranges('Saturday'),
    Sunday: ranges('Sunday'),
  }
}

const WEEKEND: readonly Weekday[] = ['Saturday', 'Sunday']

export function newDraft(timeZone: string): BookingPageDraft {
  return {
    title: '',
    slug: '',
    description: '',
    event_title: '',
    length: 30,
    slot_interval: 'Length',
    buffer: 0,
    minimum_notice: 240,
    days_ahead: 30,
    time_zone: timeZone,
    hours: week((day) => (WEEKEND.includes(day) ? [] : [{ start: '09:00', end: '17:00' }])),
    questions: [],
    meet: 'New room',
    meet_room: null,
    verify_email: false,
    calendar: '',
  }
}

export function draftOf(page: HostedBookingPage): BookingPageDraft {
  return {
    title: page.title,
    slug: page.slug,
    description: page.description ?? '',
    event_title: page.event_title ?? '',
    length: Math.max(page.length, MIN_LENGTH),
    slot_interval: page.slot_interval,
    buffer: page.buffer,
    minimum_notice: page.minimum_notice,
    days_ahead: page.days_ahead,
    time_zone: page.time_zone,
    hours: week((day) =>
      page.weekly_hours
        .filter((range) => range.weekday === day)
        .map((range) => ({ start: range.start_time, end: range.end_time }))
        .sort((a, b) => a.start.localeCompare(b.start)),
    ),
    questions: page.questions.map((question) => ({ ...question })),
    meet: page.meet,
    meet_room: page.meet_room,
    verify_email: page.verify_email,
    calendar: page.calendar,
  }
}

export function settingsOf(draft: BookingPageDraft): BookingPageSettings {
  const settings: BookingPageSettings = {
    title: draft.title.trim(),
    slug: draft.slug.trim(),
    description: draft.description.trim() || null,
    event_title: draft.event_title.trim() || null,
    length: draft.length,
    slot_interval: draft.slot_interval,
    buffer: draft.buffer,
    minimum_notice: draft.minimum_notice,
    days_ahead: draft.days_ahead,
    time_zone: draft.time_zone,
    weekly_hours: WEEKDAYS.flatMap((weekday) =>
      draft.hours[weekday].map((range) => ({
        weekday,
        start_time: range.start,
        end_time: range.end,
      })),
    ),
    questions: draft.questions
      .filter((question) => question.label.trim())
      .map((question) => ({ ...question, label: question.label.trim() })),
    meet: draft.meet,
    meet_room: draft.meet === 'One room' ? draft.meet_room : null,
    verify_email: draft.verify_email,
  }
  if (draft.calendar) settings.calendar = draft.calendar
  return settings
}

export function weekdayLabel(day: Weekday): string {
  return {
    Monday: __('Monday'),
    Tuesday: __('Tuesday'),
    Wednesday: __('Wednesday'),
    Thursday: __('Thursday'),
    Friday: __('Friday'),
    Saturday: __('Saturday'),
    Sunday: __('Sunday'),
  }[day]
}

export function weekdayShortLabel(day: Weekday): string {
  return {
    Monday: __('Mon'),
    Tuesday: __('Tue'),
    Wednesday: __('Wed'),
    Thursday: __('Thu'),
    Friday: __('Fri'),
    Saturday: __('Sat'),
    Sunday: __('Sun'),
  }[day]
}

export const SLOT_INTERVALS: readonly SlotInterval[] = ['Length', '15', '30']

export function intervalLabel(interval: SlotInterval): string {
  return { Length: __('Back to back'), '15': __('Every 15 min'), '30': __('Every 30 min') }[
    interval
  ]
}

export function horizonLabel(days: number): string {
  return __('Next {0} days', [days])
}

export function timeLabel(time: string): string {
  return dayjs(`2000-01-01T${time}`).format('h:mm A')
}

export function weeklyHoursSummary(hours: Record<Weekday, HoursRange[]>) {
  const ranges = (day: Weekday) =>
    hours[day].map((range) => `${timeLabel(range.start)} – ${timeLabel(range.end)}`).join(', ')
  const runs: { days: Weekday[]; hours: string }[] = []
  for (const day of WEEKDAYS) {
    const shown = ranges(day)
    if (!shown) continue
    const last = runs.at(-1)
    const follows = last && WEEKDAYS.indexOf(last.days.at(-1)!) === WEEKDAYS.indexOf(day) - 1
    if (last && follows && last.hours === shown) last.days.push(day)
    else runs.push({ days: [day], hours: shown })
  }
  return runs.map((run) => ({
    days:
      run.days.length > 1
        ? `${weekdayShortLabel(run.days[0]!)} – ${weekdayShortLabel(run.days.at(-1)!)}`
        : weekdayLabel(run.days[0]!),
    hours: run.hours,
  }))
}

const MINUTES_IN_DAY = 24 * 60

export function minutesLabel(minutes: number): string {
  if (minutes === 0) return __('None')
  if (minutes % MINUTES_IN_DAY === 0) {
    const days = minutes / MINUTES_IN_DAY
    return days === 1 ? __('1 day') : __('{0} days', [days])
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60
    return hours === 1 ? __('1 hour') : __('{0} hours', [hours])
  }
  if (minutes > 60) return __('{0} h {1} min', [Math.floor(minutes / 60), minutes % 60])
  return __('{0} min', [minutes])
}

export function choicesWith(
  standard: readonly number[],
  current: number,
  label: (value: number) => string = minutesLabel,
) {
  const values = standard.includes(current)
    ? standard
    : [...standard, current].sort((a, b) => a - b)
  return values.map((value) => ({ label: label(value), value }))
}
