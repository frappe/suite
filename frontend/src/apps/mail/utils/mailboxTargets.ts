interface Filed {
  mailboxes: { mailbox_id: string }[]
}

interface MailboxIds {
  snoozed?: string
  sent?: string
  drafts?: string
  screener?: string
}

export const commonMailboxIds = (items: Filed[]): string[] =>
  items.length
    ? items
        .map((item) => item.mailboxes.map((m) => m.mailbox_id))
        .reduce((common, ids) => common.filter((id) => ids.includes(id)))
    : []

export const canMoveToMailbox = (
  mailboxId: string | undefined,
  filedIn: string[],
  mailboxIds: MailboxIds,
): boolean =>
  !!mailboxId &&
  !filedIn.includes(mailboxId) &&
  ![mailboxIds.sent, mailboxIds.drafts, mailboxIds.snoozed].includes(mailboxId)
