interface Filed {
  folder_ids: string[]
  sole_folder_ids: string[]
}

export interface FolderTick {
  id: string
  ticked: 'all' | 'some' | 'none'
  removable: boolean
}

export const folderTicks = (threads: Filed[], folders: string[]): FolderTick[] =>
  folders.map((id) => {
    const filed = threads.filter((thread) => thread.folder_ids.includes(id)).length
    return {
      id,
      ticked: !filed ? 'none' : filed === threads.length ? 'all' : 'some',
      removable: threads.every((thread) => !thread.sole_folder_ids.includes(id)),
    }
  })

export const filedOf = (mails: { mailboxes: { mailbox_id: string }[] }[]): Filed => ({
  folder_ids: [...new Set(mails.flatMap((mail) => mail.mailboxes.map((m) => m.mailbox_id)))],
  sole_folder_ids: [
    ...new Set(
      mails.flatMap((mail) => (mail.mailboxes.length === 1 ? [mail.mailboxes[0].mailbox_id] : [])),
    ),
  ],
})
