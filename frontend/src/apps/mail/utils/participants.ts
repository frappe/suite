import type { Mail, Recipient, ThreadParticipant } from '@/apps/mail/types'

const MAX_PARTICIPANTS_SHOWN = 3

export const threadParticipants = (
  messages: Mail[] | undefined,
  ownEmails: Set<string>,
): ThreadParticipant[] => {
  const participants: ThreadParticipant[] = []
  const seen = new Set<string>()
  const addresses = new Set<string>()

  for (const message of messages ?? []) {
    const email = (message.from_email ?? '').trim()
    if (!email) continue

    const address = email.toLowerCase()
    const name = (message.from_name ?? '').trim()
    const key = `${address}|${name.toLowerCase()}`
    if (seen.has(key)) continue

    if (!name) {
      if (addresses.has(address)) continue
    } else {
      const unnamed = participants.find((p) => !p.name && p.email.toLowerCase() === address)
      if (unnamed) {
        unnamed.name = name
        seen.add(key)
        continue
      }
    }

    seen.add(key)
    addresses.add(address)
    participants.push({ name, email, is_self: ownEmails.has(address) })
  }

  return participants
}

const getFirstAlphabet = (str?: string) => str?.match(/\p{L}/u)?.[0]

export const getSenderInitial = (sender: { from_name?: string; from_email?: string }) =>
  getFirstAlphabet(sender.from_name) || getFirstAlphabet(sender.from_email)

const capitalizeFirst = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

const isInitial = (word: string) => /^\p{L}\.?$/u.test(word)

const firstNameOf = (fullName: string) => {
  const [first, second] = fullName.split(/\s+/)
  return isInitial(first) && second ? `${first} ${second}` : first
}

const RECIPIENT_ORDER = ['To', 'Cc', 'Bcc']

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

export const formatThreadParticipants = (participants: ThreadParticipant[]) => {
  const firstSelf = participants.findIndex((p) => p.is_self)
  const distinct = participants.filter((p, i) => !p.is_self || i === firstSelf)
  if (!distinct.length) return ''

  const nameOf = ({ name, email, is_self }: ThreadParticipant, firstNameOnly: boolean) => {
    if (is_self) return __('me')
    const fullName = name.trim()
    if (!fullName) return email
    return firstNameOnly ? firstNameOf(fullName) : fullName
  }

  const names = distinct.map((participant, i) => {
    const name = nameOf(participant, distinct.length > 1)
    return i === 0 && participant.is_self ? capitalizeFirst(name) : name
  })

  if (names.length <= MAX_PARTICIPANTS_SHOWN) return names.join(', ')
  return `${names[0]} … ${names.slice(-2).join(', ')}`
}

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
