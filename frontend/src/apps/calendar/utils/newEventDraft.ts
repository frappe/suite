import { newGuest } from '@/apps/calendar/utils'
import dayjs from '@/apps/calendar/utils/dayjs'
import type { EventForm, FormAlert, FormParticipant } from '@/apps/calendar/utils/eventWrite'
import { extractNameFromEmail } from '@/apps/calendar/utils/format'

export interface NewEventDraft {
  title?: string
  participants?: readonly { email: string; name?: string; image?: string }[]
  start?: DraftMoment
  end?: DraftMoment
  calendar?: string
  meet?: MeetChoice
}

export interface MeetChoice {
  link: string | null | undefined
  mint: boolean
}

export interface DraftMoment {
  date: string
  time?: string
}

export interface CreatedEvent {
  id: string
  account: string
  date: string
}

export const draftGuests = (draft: NewEventDraft | undefined) =>
  (draft?.participants ?? []).map((person) => ({
    ...newGuest(person.email, person.name),
    user_image: person.image,
  }))

const lower = (address: string) => address.toLowerCase()

export const withoutReader = <P extends { email: string }>(
  participants: readonly P[],
  ownAddresses: readonly string[],
  organizer?: string,
): P[] => {
  const own = new Set(ownAddresses.map(lower))
  return participants.filter(
    (person) => !own.has(lower(person.email)) || lower(person.email) === lower(organizer ?? ''),
  )
}

export const seatOrganizer = <O extends { email: string }, P extends { email: string }>(
  participants: readonly P[],
  organizer: O,
): (O | P)[] => [
  organizer,
  ...participants.filter((person) => lower(person.email) !== lower(organizer.email)),
]

export const defaultStartTime = (date: string) =>
  dayjs(date).isToday() && dayjs().hour() < 22
    ? dayjs().add(1, 'hour').startOf('hour').format('HH:mm')
    : '10:00'

export interface NewEventTimes {
  isAllDay: boolean
  startDate: string
  startTime: string
  endDate: string
  endTime: string
}

export const newEventTimes = (
  draft: NewEventDraft | undefined,
  slot: { date: string; time: string; isAllDay: boolean },
  minutes: number,
): NewEventTimes => {
  const slotEnd = dayjs(slot.time, 'HH:mm').add(minutes, 'minute').format('HH:mm')
  const start = draft?.start
  if (!start)
    return {
      isAllDay: slot.isAllDay,
      startDate: slot.date,
      startTime: slot.time,
      endDate: slot.date,
      endTime: slotEnd,
    }
  if (!start.time) {
    const last = draft?.end?.date
    return {
      isAllDay: true,
      startDate: start.date,
      startTime: slot.time,
      endDate: last && last > start.date ? last : start.date,
      endTime: slotEnd,
    }
  }
  const startsAt = dayjs(`${start.date}T${start.time}`)
  const named = draft?.end?.time ? dayjs(`${draft.end.date}T${draft.end.time}`) : undefined
  const endsAt = named?.isAfter(startsAt) ? named : startsAt.add(minutes, 'minute')
  return {
    isAllDay: false,
    startDate: startsAt.format('YYYY-MM-DD'),
    startTime: startsAt.format('HH:mm'),
    endDate: endsAt.format('YYYY-MM-DD'),
    endTime: endsAt.format('HH:mm'),
  }
}

type Seated = { user_image?: string | null; full_name?: string | null } | null

export const organizerSeat = (identity: { email: string; _name?: string }, user?: Seated) => ({
  email: identity.email,
  _name: identity._name || user?.full_name,
  user_image: user?.user_image,
})

type Named = { email: string; _name?: unknown }
const firstName = (person: Named) => {
  const name = typeof person._name === 'string' ? person._name.trim() : ''
  return (name || extractNameFromEmail(person.email)).split(/\s+/)[0]
}

export const pairTitle = (organizer: Named | undefined, guests: readonly Named[]) =>
  organizer && guests.length === 1 ? `${firstName(organizer)} <> ${firstName(guests[0])}` : ''

type Slot = Pick<EventForm, 'isAllDay' | 'startDate' | 'endDate' | 'startTime' | 'endTime'>

export const newEventForm = (made: {
  times: Slot
  title: string
  organizer?: { email: string; _name?: string }
  user?: Seated
  calendarId: string
  guests: FormParticipant[]
  locations: string[]
  meeting: string
  alerts: FormAlert[]
  freeBusy: string
  privacy: string
  description?: string
  recurrence_rule?: EventForm['recurrence_rule']
}): EventForm => {
  const { organizer, user } = made
  const seat = organizer && organizerSeat(organizer, user)
  return {
    ...made.times,
    title: made.title.trim() || pairTitle(seat, made.guests),
    organizer: organizer?.email,
    calendar_ids: made.calendarId ? [made.calendarId] : [],
    recurrence_rule: made.recurrence_rule,
    privacy: made.privacy,
    free_busy_status: made.freeBusy,
    description: made.description,
    locations: made.locations.map((place) => place.trim()).filter(Boolean),
    links: made.meeting ? [{ href: made.meeting, content_type: 'text/html' }] : [],
    participants: seat
      ? seatOrganizer(made.guests, { ...seat, participation_status: 'ACCEPTED' })
      : made.guests,
    alerts: made.alerts,
  }
}
