import type { Mail } from '@/apps/mail/types'
import { isMailSeen, mailCopyIds } from '@/apps/mail/utils/mailCopies'

export const lastMessageOf = (thread: Mail[]): Mail | undefined =>
  [...thread].reverse().find((mail) => !mail.draft) ?? thread.at(-1)

export const isCollapsed = (mail: Mail, lastMessage: Mail | undefined): boolean =>
  !!(mail.collapsed && !mail.draft && mail !== lastMessage)

export const MAX_OPEN = 30
export const NEWEST_OPEN = 20
export const FOLD_BATCH = 25

const seenBetween = (thread: Mail[]) => {
  const last = lastMessageOf(thread)
  return thread.filter((mail) => isMailSeen(mail) && !mail.draft && mail !== last)
}

const todaysFold = (thread: Mail[]): Set<string> => {
  const seen = seenBetween(thread)
  return new Set(seen.length < 4 ? [] : seen.slice(1, -1).map((mail) => mail.name))
}

const isFlood = (thread: Mail[], fold: Set<string>) =>
  thread.filter((mail) => !fold.has(mail.name)).length > MAX_OPEN

const floodFold = (thread: Mail[], match?: string): Set<string> => {
  const written = thread.flatMap((mail) => (mail.draft ? [] : [mail.name]))
  const kept = new Set([thread[0]?.name, ...written.slice(-NEWEST_OPEN)])
  return new Set(
    thread.flatMap((mail) =>
      kept.has(mail.name) || mail.draft || (match && mailCopyIds(mail).includes(match))
        ? []
        : [mail.name],
    ),
  )
}

export const foldedNames = (thread: Mail[], match?: string): string[] => {
  const fold = todaysFold(thread)
  const hidden = isFlood(thread, fold) ? floodFold(thread, match) : fold
  return thread.flatMap((mail) => (hidden.has(mail.name) ? [mail.name] : []))
}

export const stillFolded = (folded: readonly string[], thread: Mail[]): Set<string> => {
  const between = new Set(
    seenBetween(thread)
      .slice(1, -1)
      .map((mail) => mail.name),
  )
  const hideable = isFlood(thread, todaysFold(thread))
    ? new Set([...between, ...floodFold(thread)])
    : between
  return new Set(folded.filter((name) => hideable.has(name)))
}

// The newest of the folded mail: the messages just before those already shown, which is where a
// reader opening the fold is going, from the newest back towards the first message.
export const nextFoldBatch = (thread: Mail[], folded: Set<string>): string[] =>
  thread
    .filter((mail) => folded.has(mail.name))
    .slice(-FOLD_BATCH)
    .map((mail) => mail.name)

export const holdNewestOpen = (thread: Mail[]) => {
  const newest = lastMessageOf(thread)
  if (newest) newest.collapsed = false
}
