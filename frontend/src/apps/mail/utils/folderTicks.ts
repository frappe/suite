// Where threads are filed, as the ticks of a folder menu. A thread can sit in several folders at
// once, so one list of boxes says where it is and changes it, instead of separate Add To and Remove
// From menus that each showed only half of it.

/** Where a thread's copies are, and where one of them is and nowhere else (see row_summary.py). */
interface Filed {
  folder_ids: string[]
  sole_folder_ids: string[]
}

export interface FolderTick {
  id: string
  /** Every thread in it, some of them, or none. */
  ticked: 'all' | 'some' | 'none'
  /** Whether it can be unticked: taking a message out of its only folder would leave it nowhere. */
  removable: boolean
}

/**
 * The ticks for `threads`. A thread is in a folder while any of its messages is, as a conversation
 * is read: one you have answered has its replies in Sent, not the Inbox, and asking for all of them
 * left the Inbox half-ticked on every thread you had replied to.
 */
export const folderTicks = (threads: Filed[], folders: string[]): FolderTick[] =>
  folders.map((id) => {
    const filed = threads.filter((thread) => thread.folder_ids.includes(id)).length
    return {
      id,
      ticked: !filed ? 'none' : filed === threads.length ? 'all' : 'some',
      removable: threads.every((thread) => !thread.sole_folder_ids.includes(id)),
    }
  })

/** A thread's filing read off its messages, for the open thread, which holds them. */
export const filedOf = (mails: { mailboxes: { mailbox_id: string }[] }[]): Filed => ({
  folder_ids: [...new Set(mails.flatMap((mail) => mail.mailboxes.map((m) => m.mailbox_id)))],
  sole_folder_ids: [
    ...new Set(
      mails.flatMap((mail) => (mail.mailboxes.length === 1 ? [mail.mailboxes[0].mailbox_id] : [])),
    ),
  ],
})
