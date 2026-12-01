type Filed = { draft?: number | boolean | null; mailboxes: { mailbox_id: string }[] }

export const isReceived = (mail: Filed, sentId?: string): boolean =>
  !mail.draft && !mail.mailboxes.some((mailbox) => mailbox.mailbox_id === sentId)

export const holdsReceivedMail = (mails: Filed[], sentId?: string): boolean =>
  mails.some((mail) => isReceived(mail, sentId))

export const archivable = (
  mails: Filed[],
  boxes: { sent?: string; archive?: string; inbox?: string },
): boolean =>
  mails.some((mail) => {
    if (mail.draft) return false
    const ids = mail.mailboxes.map((mailbox) => mailbox.mailbox_id)
    if (!isReceived(mail, boxes.sent)) return ids.includes(boxes.inbox ?? '')
    return !ids.includes(boxes.archive ?? '') || ids.includes(boxes.inbox ?? '')
  })

export const unarchivable = (
  mails: Filed[],
  boxes: { sent?: string; archive?: string; inbox?: string },
): boolean =>
  !archivable(mails, boxes) &&
  mails.some(
    (mail) => !mail.draft && mail.mailboxes.some((mailbox) => mailbox.mailbox_id === boxes.archive),
  )

type Described<F> = { filed_in: F[]; holds_received: 0 | 1 }

export const receivedFolders = <F extends { mailbox_id: string }>(
  row: Described<F>,
  boxes: { sent?: string; inbox?: string; drafts?: string },
  shown: string,
): F[] =>
  row.filed_in.filter(
    (folder) => ![boxes.inbox, boxes.sent, boxes.drafts, shown].includes(folder.mailbox_id),
  )

export const searchFolders = <F extends { mailbox_id: string }>(
  row: Described<F>,
  boxes: { sent?: string; drafts?: string },
): F[] =>
  row.filed_in.filter(
    (folder) =>
      folder.mailbox_id !== boxes.drafts &&
      (!row.holds_received || folder.mailbox_id !== boxes.sent),
  )
