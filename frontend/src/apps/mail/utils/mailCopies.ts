import type { Mail, MailCopy } from '@/apps/mail/types'

/**
 * A message together with the other copies of it the account holds.
 *
 * Mail you send to yourself — directly, by copying yourself, or through a list you are on — leaves
 * two of the same message behind: the copy saved in Sent, and the copy delivery filed. The server
 * hands the thread one of them (see `collapse_duplicate_copies`) with the rest hanging off it as
 * `duplicates`, so the conversation reads once and the row counts once.
 *
 * Which is exactly the split to keep in mind here: **render the message, act on its copies**. An
 * action that reaches only the copy on screen leaves the invisible one behind, and the invisible one
 * still counts — a trashed mail keeps a twin in Sent, an unstarred thread stays starred (JMAP asks
 * whether *any* message in the thread carries the keyword), and a conversation marked read stays
 * unread. Undo has the same appetite: each copy must go back to the mailboxes it came from, which is
 * why a copy carries its own membership rather than the survivor's.
 *
 * Every message but a self-addressed handful has no twin, so these are lists of one.
 */
export const mailCopies = (mail: Mail): MailCopy[] => [mail, ...(mail.duplicates ?? [])]

/**
 * Whether the reader has read `mail`: any copy of it read counts. A reply sent to yourself is
 * delivered unread, and that delivered copy is the one the thread shows, but its copy in Sent was
 * read as it was written — it is not news to the person who just sent it.
 */
export const isMailSeen = (mail: Mail): boolean => mailCopies(mail).some((copy) => !!copy.seen)

/**
 * Each row of `mails` under the id of every copy it stands for, with that copy. Which copy the server
 * leads with changes: a reply to yourself is its Sent copy until it is delivered, and the delivered
 * copy from then on. A thread already showing one finds the same message under the other here, and
 * the copy it shows, whose folders and star are its own.
 */
export const byCopyId = (mails: Mail[]): Map<string, { message: Mail; copy: MailCopy }> =>
  new Map(
    mails.flatMap((message) =>
      mailCopies(message).map((copy) => [copy.id, { message, copy }] as const),
    ),
  )

/** The copies of `fresh` other than the one shown under `id`: what that row's actions also reach. */
export const copiesBeside = (fresh: Mail, id: string): MailCopy[] =>
  mailCopies(fresh).filter((copy) => copy.id !== id)

/** The mail ids an action on `mail` should carry: its own, and those of the copies it stands for. */
export const mailCopyIds = (mail: Mail): string[] => mailCopies(mail).map((copy) => copy.id)

/** The same, as Mail Message document names — what deletes are addressed by. */
export const mailCopyNames = (mail: Mail): string[] => mailCopies(mail).map((copy) => copy.name)
