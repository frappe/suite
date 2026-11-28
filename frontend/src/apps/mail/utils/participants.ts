import type { Recipient, Thread, ThreadParticipant } from '@/apps/mail/types'

// Past this many names the middle of the list is dropped for an ellipsis, keeping the
// thread's first sender and its two most recent — the ends identify a conversation.
const MAX_PARTICIPANTS_SHOWN = 3

/**
 * Everyone who has written in a thread, in the order they first wrote, de-duplicated by name and
 * address, with the account's own addresses (`ownEmails`, lowercased) marked as the user. This is
 * what the list row names, in place of the latest message's sender alone: a thread you have replied
 * to led with your own name, which read as though you had started it.
 *
 * The server works the cast out, as a row no longer carries its conversation (see participants_of in
 * suite/mail/row_summary.py, which says why the name and address both make the key). A search's row
 * names its match's sender rather than the conversation's people (see MailListItem).
 */
export const threadParticipants = (
  row: Pick<Thread, 'participants'>,
  ownEmails: Set<string>,
): ThreadParticipant[] =>
  row.participants.map((participant) => ({
    ...participant,
    is_self: ownEmails.has(participant.email.toLowerCase()),
  }))

const getFirstAlphabet = (str?: string) => str?.match(/\p{L}/u)?.[0]

/** The letter on a sender's avatar: their name's first, or their address's when they go by no name. */
export const getSenderInitial = (sender: { from_name?: string; from_email?: string }) =>
  getFirstAlphabet(sender.from_name) || getFirstAlphabet(sender.from_email)

const capitalizeFirst = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

// "M", "M." — an initial standing before the name rather than being it.
const isInitial = (word: string) => /^\p{L}\.?$/u.test(word)

// The name a person goes by in a line of several: their first, except where that is an initial, which
// names nobody — "M Umair Sayed" reads as "M Umair". Relay threads (a forum, an issue tracker) made
// this worth handling: they name several people on rows that used to name one.
const firstNameOf = (fullName: string) => {
  const [first, second] = fullName.split(/\s+/)
  return isInitial(first) && second ? `${first} ${second}` : first
}

const RECIPIENT_ORDER = ['To', 'Cc', 'Bcc']

/**
 * The person a row's avatar stands for: the first in the thread who isn't the user. Where nobody else
 * has written (a mail sent and not answered, a draft, a search result) and the row's own mail is the
 * user's, the first they wrote to, To before Cc and Bcc. The user themselves when they wrote to nobody
 * else.
 *
 * The avatar IMAGE is chosen server-side by the same rule (add_user_images_to_emails skips the user's
 * own addresses), so deriving the fallback letter from anywhere else — the latest sender, say, which is
 * the user on any thread they have answered — puts one person's initial on another's photo.
 */
const primaryParticipant = (
  participants: ThreadParticipant[],
  row: { from_email?: string; recipients?: Recipient[] },
  ownEmails: Set<string>,
): ThreadParticipant | undefined => {
  const other = participants.find((p) => !p.is_self)
  if (other) return other
  const own = (email?: string) => !!email && ownEmails.has(email.toLowerCase())
  const recipients = own(row.from_email) ? (row.recipients ?? []) : []
  const writtenTo = RECIPIENT_ORDER.flatMap((type) =>
    recipients.filter((r) => r.type === type),
  ).find((r) => !own(r.email))
  if (writtenTo)
    return { name: writtenTo.display_name ?? '', email: writtenTo.email, is_self: false }
  return participants[0]
}

/**
 * The name(s) a thread row goes by: everyone who has written in it, in the order they
 * first wrote, with the user's own addresses collapsed to "me" — "Alice, me",
 * "Alice … Carol, me", "Me, Alice".
 *
 * A thread is named after its participants rather than after its latest sender because
 * replying to one made the row read as though the user had sent it: an incoming mail
 * answered once was filed under the answerer's own name, with no trace of who had
 * written in. Everyone keeps their place in the conversation, so an inbox thread still
 * leads with whoever started it.
 *
 * Several names are shortened to first names to fit the line; a lone participant keeps
 * their full one.
 */
export const formatThreadParticipants = (participants: ThreadParticipant[]) => {
  // The user may have written from more than one of their addresses; they're still one name.
  const firstSelf = participants.findIndex((p) => p.is_self)
  const distinct = participants.filter((p, i) => !p.is_self || i === firstSelf)
  if (!distinct.length) return ''

  const nameOf = ({ name, email, is_self }: ThreadParticipant, firstNameOnly: boolean) => {
    if (is_self) return __('me')
    const fullName = name.trim()
    if (!fullName) return email
    return firstNameOnly ? firstNameOf(fullName) : fullName
  }

  // "me" is a word standing in for a name, so it reads lowercase inside the line ("Figma, me")
  // and is capitalized only where it heads the row. Real names arrive capitalized already, and an
  // address standing in for a missing name ("noreply@frappe.io") must be left exactly as it is.
  const names = distinct.map((participant, i) => {
    const name = nameOf(participant, distinct.length > 1)
    return i === 0 && participant.is_self ? capitalizeFirst(name) : name
  })

  if (names.length <= MAX_PARTICIPANTS_SHOWN) return names.join(', ')
  return `${names[0]} … ${names.slice(-2).join(', ')}`
}

/**
 * The letter behind a thread row's avatar, for a contact with no picture: the initial of whoever the
 * picture itself would be of (see primaryParticipant). `fallback` is the row's own mail, its sender
 * and who it went to, for a row that names nobody else.
 */
export const threadAvatarLabel = (
  participants: ThreadParticipant[],
  fallback: { from_name?: string; from_email?: string; recipients?: Recipient[] },
  ownEmails: Set<string>,
) => {
  const primary = primaryParticipant(participants, fallback, ownEmails)
  if (!primary) return getSenderInitial(fallback)
  return getSenderInitial({ from_name: primary.name, from_email: primary.email })
}

/** The name(s) a thread row goes by, falling back to its own sender when it names nobody. */
export const threadDisplayName = (
  participants: ThreadParticipant[],
  fallback: { from_name?: string; from_email?: string },
) => formatThreadParticipants(participants) || fallback.from_name || fallback.from_email
