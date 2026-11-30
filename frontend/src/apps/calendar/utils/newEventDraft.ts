import { newGuest } from '@/apps/calendar/utils'
import dayjs from '@/apps/calendar/utils/dayjs'

export interface NewEventDraft {
  title?: string
  participants?: readonly { email: string; name?: string }[]
  start?: DraftMoment
  end?: DraftMoment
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
  (draft?.participants ?? []).map((person) => newGuest(person.email, person.name))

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
