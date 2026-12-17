import { translate as __ } from '@/platform/translation'

export const GUEST_FIELDS = [
  'calendar_ids',
  'alerts',
  'use_default_alerts',
  'free_busy_status',
  'privacy',
  'keywords',
] as const

const guestKeys: ReadonlySet<string> = new Set(GUEST_FIELDS)

const address = (email?: string | null) => (email ?? '').toLowerCase().replace(/^mailto:/, '')

/**
 * Whether someone else organises the event: it has an organiser, and it is none of the
 * reader's own addresses. Only the reader's own account is judged; an event on a calendar
 * shared with them is left to the server.
 *
 * @param event - The event as the calendar holds it.
 * @param own - The reader's account and the addresses it organises as.
 */
export const organisedElsewhere = (
  event: { organizer?: string | null; account?: string },
  own: { account?: string | null; emails: readonly string[] },
): boolean => {
  const organizer = address(event.organizer)
  if (!organizer || (own.account && event.account && event.account !== own.account)) return false
  return !own.emails.some((email) => address(email) === organizer)
}

/**
 * The part of a write an attendee may make.
 *
 * @param fields - Field values by name.
 */
export const guestPart = <T extends Record<string, unknown>>(fields: T): Partial<T> => {
  const part: Partial<T> = {}
  for (const key in fields) if (guestKeys.has(key)) part[key] = fields[key]
  return part
}

/**
 * The organiser's name as the event lists them, or their address.
 *
 * @param event - The event, with its participants.
 */
export const organiserName = (event: {
  organizer?: string | null
  participants?: readonly { email?: unknown; _name?: unknown }[] | null
}) => {
  const organizer = address(event.organizer)
  const seat = event.participants?.find(
    (person) => typeof person.email === 'string' && address(person.email) === organizer,
  )
  return typeof seat?._name === 'string' && seat._name ? seat._name : organizer
}

/**
 * The line a guest reads when they try to change what is not theirs.
 *
 * @param event - The event, with its organiser and participants.
 */
export const organisedByNote = (event: Parameters<typeof organiserName>[0]) =>
  __('Organised by {0}: only they can change this', [organiserName(event)])

/**
 * The line a guest reads at the top of the editor, pointing to what they can change.
 *
 * @param event - The event, with its organiser and participants.
 */
export const guestEditorNote = (event: Parameters<typeof organiserName>[0]) =>
  __('Organised by {0}. You can change your own settings below.', [organiserName(event)])
