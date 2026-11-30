import type { Mail } from '@/apps/mail/types'

export const lastMessageOf = (thread: Mail[]): Mail | undefined =>
  [...thread].reverse().find((mail) => !mail.draft) ?? thread.at(-1)

export const isCollapsed = (mail: Mail, lastMessage: Mail | undefined): boolean =>
  !!(mail.collapsed && !mail.draft && mail !== lastMessage)

export const foldedNames = (thread: Mail[]): string[] => {
  const last = lastMessageOf(thread)
  const seen = thread.filter((mail) => mail.seen && !mail.draft && mail !== last)
  if (seen.length < 4) return []
  return seen.slice(1, -1).map((mail) => mail.name)
}

export const stillFolded = (folded: readonly string[], thread: Mail[]): Set<string> => {
  const last = lastMessageOf(thread)
  const seen = thread.filter((mail) => mail.seen && !mail.draft && mail !== last)
  const hideable = new Set(seen.slice(1, -1).map((mail) => mail.name))
  return new Set(folded.filter((name) => hideable.has(name)))
}

export const holdNewestOpen = (thread: Mail[]) => {
  const newest = lastMessageOf(thread)
  if (newest) newest.collapsed = false
}
