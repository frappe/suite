import type { Mail, MailCopy, Thread } from '@/apps/mail/types'

export const mailCopies = (mail: Mail): MailCopy[] => [mail, ...(mail.duplicates ?? [])]

export const isMailSeen = (mail: Mail): boolean => mailCopies(mail).some((copy) => !!copy.seen)

export const byCopyId = (mails: Mail[]): Map<string, { message: Mail; copy: MailCopy }> =>
  new Map(
    mails.flatMap((message) =>
      mailCopies(message).map((copy) => [copy.id, { message, copy }] as const),
    ),
  )

export const copiesBeside = (fresh: Mail, id: string): MailCopy[] =>
  mailCopies(fresh).filter((copy) => copy.id !== id)

export const mailCopyIds = (mail: Mail): string[] => mailCopies(mail).map((copy) => copy.id)

export const mailCopyNames = (mail: Mail): string[] => mailCopies(mail).map((copy) => copy.name)

export const rowMailIds = (thread: Thread): string[] => {
  const shown = (thread.messages ?? []).find((mail) => mailCopyIds(mail).includes(thread.id))
  return shown ? mailCopyIds(shown) : [thread.id]
}

export const threadPinIds = (thread: Thread): string[] =>
  thread.messages?.length ? thread.messages.flatMap(mailCopyIds) : [thread.id]

export const threadStarIds = (thread: Thread, flagged: boolean): string[] => {
  if (flagged) return rowMailIds(thread)
  const starred = (thread.messages ?? [])
    .flatMap(mailCopies)
    .filter((copy) => copy.flagged)
    .map((copy) => copy.id)
  return [...new Set([...rowMailIds(thread), ...starred])]
}
