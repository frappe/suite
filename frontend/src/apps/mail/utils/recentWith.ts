interface Row {
  mailboxes: { mailbox_id: string }[]
}

export const homeMailbox = (row: Row, preferred: string[]): string | undefined => {
  const ids = row.mailboxes.map((mailbox) => mailbox.mailbox_id)
  return preferred.find((id) => id && ids.includes(id)) ?? ids[0]
}
