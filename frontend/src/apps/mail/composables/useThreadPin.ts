import { api, client } from '@/api'
import type { Thread } from '@/apps/mail/types'
import { raiseOptimisticToast } from '@/apps/mail/utils'
import { actingOn, actOnConversations } from '@/apps/mail/utils/conversationActs'
import { translate as __ } from '@/platform/translation'

export const useThreadPin = () => {
  const said = (pinned: boolean, many = false) =>
    many
      ? pinned
        ? __('Conversations pinned')
        : __('Conversations unpinned')
      : pinned
        ? __('Conversation pinned')
        : __('Conversation unpinned')

  const pinMails = (account: string, ids: string[], pinned: boolean, mailbox: string) =>
    raiseOptimisticToast(
      client.mutation(api.mail.messages.pin, { account, ids, pinned, mailbox }),
      { onClick: said(pinned) },
    )

  const pinThreads = (threads: Thread[], pinned: boolean, mailbox?: string) => {
    const byFolder = new Map<string, { account: string; mailbox: string; rows: Thread[] }>()
    for (const thread of threads) {
      const { account } = thread
      const folder = mailbox ?? thread.inbox ?? ''
      const key = `${account}|${folder}`
      const entry = byFolder.get(key) ?? { account, mailbox: folder, rows: [] }
      entry.rows.push(thread)
      byFolder.set(key, entry)
    }
    raiseOptimisticToast(
      Promise.all(
        [...byFolder.values()].map(({ account, mailbox, rows }) =>
          actOnConversations({
            account,
            view: mailbox,
            ...actingOn(mailbox, rows),
            action: pinned ? 'pin' : 'unpin',
            mailbox,
          }),
        ),
      ),
      { onClick: said(pinned, threads.length > 1) },
    )
  }

  return { pinThreads, pinMails }
}
