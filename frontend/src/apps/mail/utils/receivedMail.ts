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

export const receivedFolders = <F extends { mailbox_id: string }>(
  mails: (Filed & { mailboxes: F[] })[],
  boxes: { sent?: string; inbox?: string; drafts?: string },
  shown: string,
): F[] => foldersOf(mails, boxes.sent, [boxes.inbox, boxes.sent, boxes.drafts, shown])

export const searchFolders = <F extends { mailbox_id: string }>(
  mails: (Filed & { mailboxes: F[] })[],
  boxes: { sent?: string; drafts?: string },
): F[] =>
  foldersOf(
    mails,
    boxes.sent,
    holdsReceivedMail(mails, boxes.sent) ? [boxes.sent, boxes.drafts] : [boxes.drafts],
  )

const foldersOf = <F extends { mailbox_id: string }>(
  mails: (Filed & { mailboxes: F[] })[],
  sent: string | undefined,
  skipped: (string | undefined)[],
): F[] => {
  const described = holdsReceivedMail(mails, sent)
    ? mails.filter((mail) => isReceived(mail, sent))
    : mails.filter((mail) => !mail.draft)
  const folders = new Map<string, F>()
  for (const mail of described)
    for (const folder of mail.mailboxes)
      if (!skipped.includes(folder.mailbox_id) && !folders.has(folder.mailbox_id))
        folders.set(folder.mailbox_id, folder)
  return [...folders.values()]
}
