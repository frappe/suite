import type { Mail, MailCopy } from '@/apps/mail/types'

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
