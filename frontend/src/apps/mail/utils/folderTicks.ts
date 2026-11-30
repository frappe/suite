interface Filed {
  mailboxes: { mailbox_id: string }[]
}

export interface FolderTick {
  id: string
  ticked: 'all' | 'some' | 'none'
  removable: boolean
}

const isIn = (mail: Filed, id: string) => mail.mailboxes.some((m) => m.mailbox_id === id)

export const folderTicks = (threads: Filed[][], folders: string[]): FolderTick[] =>
  folders.map((id) => {
    const filed = threads.filter((mails) => mails.some((mail) => isIn(mail, id))).length
    return {
      id,
      ticked: !filed ? 'none' : filed === threads.length ? 'all' : 'some',
      removable: threads.flat().every((mail) => !isIn(mail, id) || mail.mailboxes.length > 1),
    }
  })
