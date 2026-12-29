import type { Recipient, Thread, ThreadParticipant } from '@/apps/mail/types'

const MAX_PARTICIPANTS_SHOWN = 3

export const threadParticipants = (
  row: Pick<Thread, 'participants'>,
  ownEmails: Set<string>,
): ThreadParticipant[] =>
  row.participants.map((participant) => ({
    ...participant,
    is_self: ownEmails.has(participant.email.toLowerCase()),
  }))

const getFirstAlphabet = (str?: string) => str?.match(/\p{L}/u)?.[0]

export const getSenderInitial = (sender: { from_name?: string; from_email?: string }) =>
  getFirstAlphabet(sender.from_name) || getFirstAlphabet(sender.from_email)

const capitalizeFirst = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

const isInitial = (word: string) => /^\p{L}\.?$/u.test(word)

const firstNameOf = (fullName: string) => {
  const [first = fullName, second] = fullName.split(/[\s,]+/).filter(Boolean)
  return isInitial(first) && second ? `${first} ${second}` : first
}

const RECIPIENT_ORDER = ['To', 'Cc', 'Bcc']

const primaryParticipant = (
  participants: ThreadParticipant[],
  row: { from_email?: string; recipients?: Recipient[] },
  ownEmails: Set<string>,
): ThreadParticipant | undefined => {
  const other = participants.findLast((p) => !p.is_self)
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

interface SenderPart {
  text: string
  unread: boolean
}

const namedOnRow = (participants: ThreadParticipant[]) => {
  const head = participants.find((p) => p.first) ?? participants[0]
  if (!head) return []
  const rest = participants.filter((p) => p !== head)
  const lastSelf = head.is_self ? -1 : rest.findLastIndex((p) => p.is_self)
  return [head, ...rest.filter((p, i) => !p.is_self || i === lastSelf)]
}

const withUnreadMail = (participants: ThreadParticipant[]) => {
  const unread = participants.filter((p) => p.unread)
  const writers = unread.length ? unread : participants
  const others = writers.filter((p) => !p.is_self)
  return others.length ? others : writers
}

const keptNames = (names: SenderPart[]) => {
  if (names.length <= MAX_PARTICIPANTS_SHOWN) return names
  const kept = [names[0], ...names.slice(-2)]
  const hidden = kept.some((name) => name.unread) ? undefined : names.findLast((n) => n.unread)
  return hidden ? [names[0], hidden, names[names.length - 1]] : kept
}

export const threadSenderParts = (
  participants: ThreadParticipant[],
  rowUnread = false,
): SenderPart[] => {
  const shown = namedOnRow(participants)
  if (!shown.length) return []

  const nameOf = ({ name, email, is_self }: ThreadParticipant, firstNameOnly: boolean) => {
    if (is_self) return __('me')
    const fullName = name.trim()
    if (!fullName) return email
    return firstNameOnly ? firstNameOf(fullName) : fullName
  }

  const unread = rowUnread ? withUnreadMail(participants) : []
  const names = shown.map((participant, i) => {
    const name = nameOf(participant, shown.length > 1)
    return {
      text: i === 0 && participant.is_self ? capitalizeFirst(name) : name,
      unread: unread.some((p) => p === participant || (p.is_self && participant.is_self)),
    }
  })

  const kept = keptNames(names)
  const elided = kept.length < names.length
  return kept.flatMap((name, i) => {
    if (i === 0) return [name]
    return [{ text: i === 1 && elided ? ' … ' : ', ', unread: false }, name]
  })
}

export const formatThreadParticipants = (participants: ThreadParticipant[]) =>
  threadSenderParts(participants)
    .map((part) => part.text)
    .join('')

export const threadAvatarLabel = (
  participants: ThreadParticipant[],
  fallback: { from_name?: string; from_email?: string; recipients?: Recipient[] },
  ownEmails: Set<string>,
) => {
  const primary = primaryParticipant(participants, fallback, ownEmails)
  if (!primary) return getSenderInitial(fallback)
  return getSenderInitial({ from_name: primary.name, from_email: primary.email })
}

export const threadDisplayName = (
  participants: ThreadParticipant[],
  fallback: { from_name?: string; from_email?: string },
) => formatThreadParticipants(participants) || fallback.from_name || fallback.from_email
