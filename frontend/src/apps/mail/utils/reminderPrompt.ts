import { api, client } from '@/api'
import type { Mail } from '@/apps/mail/types'
import { formatDateTime } from '@/apps/mail/utils/datetime'
import { translate as __ } from '@/platform/translation'

export const isYours = (mail: Pick<Mail, 'mailboxes'>, sent: string) =>
  !!sent && mail.mailboxes.some((box) => box.mailbox_id === sent)

export const lastWordIsYours = (
  mails: Pick<Mail, 'id' | 'draft' | 'mailboxes'>[],
  sent: string,
) => {
  const last = mails.filter((mail) => mail.id && !mail.draft).at(-1)
  return !!last && isYours(last, sent)
}

export const setReplyReminder = async (account: string, ids: string[], at: string) => {
  const { remind_at } = await client.mutation(api.mail.messages.remindIfNoReply, {
    account,
    ids,
    remind_at: at,
  })
  return remind_at ?? at
}

export const reminderSetMessage = (at: string) =>
  __('Reminder set for {0}', [formatDateTime(at, 'ddd, MMM D, h:mm A')])
