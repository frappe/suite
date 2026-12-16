import { getRepeatMessage } from '@/apps/calendar/utils/format'

interface MetaEvent {
  status?: string
  locations?: Array<{ _name?: string }>
  links?: Array<{ href?: string }>
  recurrence_rule?: { frequency?: string }
  organizer?: string
  participants?: Array<{
    participation_status?: string
    email?: string
    _name?: string
    user_image?: string
  }>
}

export const eventPlace = (event: MetaEvent): string => {
  const place = event.locations?.find((l) => l._name)?._name
  if (place) return place
  if (event.links?.some((l) => l?.href?.includes('/meet/'))) return __('Frappe Meet')
  return ''
}

const eventRepeat = (event: MetaEvent): string => {
  if (!event.recurrence_rule?.frequency) return ''
  return getRepeatMessage(event.recurrence_rule) || ''
}

const people = (event: MetaEvent) => event.participants ?? []

export const givesTimeBack = (event: MetaEvent, isOwnEmail: (email: string) => boolean) =>
  event.status === 'Cancelled' ||
  people(event).some((p) => p.participation_status === 'DECLINED' && isOwnEmail(p.email ?? ''))

/** The viewer was invited and has not answered yet. An organiser is never asked. */
export const awaitsReply = (event: MetaEvent, isOwnEmail: (email: string) => boolean) =>
  event.status !== 'Cancelled' &&
  !isOwnEmail(event.organizer ?? '') &&
  people(event).some((p) => p.participation_status === 'NEEDS-ACTION' && isOwnEmail(p.email ?? ''))

export const eventPeople = (event: MetaEvent): string => {
  const count = people(event).length
  return count > 1 ? __('{0} people', [String(count)]) : ''
}

export const eventDescription = (event: MetaEvent): string =>
  [eventRepeat(event), eventPlace(event)].filter(Boolean).join(' · ')

export const eventRowDescription = (event: MetaEvent, daySpan?: string | null): string =>
  [eventDescription(event), daySpan].filter(Boolean).join(' · ')
