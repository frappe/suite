import { reactive } from 'vue'

import type { Mail, MailCopy } from '@/apps/mail/types'
import type { OpenedConversation } from '@/apps/mail/utils/conversationContent'

const copyEntry = (copy: MailCopy) => ({
  id: copy.id,
  received_at: copy.received_at,
  seen: copy.seen,
  draft: copy.draft,
  flagged: copy.flagged,
  junk: copy.junk,
  mailbox_ids: copy.mailboxes.map((mailbox) => mailbox.mailbox_id),
})

const entryOf = (mail: Partial<Mail>): OpenedConversation['index'][number] => {
  const entry: OpenedConversation['index'][number] = {
    id: mail.id ?? '',
    received_at: mail.received_at ?? '',
    seen: mail.seen ?? 1,
    draft: mail.draft ?? 0,
    flagged: mail.flagged ?? 0,
    junk: mail.junk ?? 0,
    unscreened: mail.unscreened ?? 0,
    mailbox_ids: (mail.mailboxes ?? []).map((mailbox) => mailbox.mailbox_id),
  }
  if (mail.pinned_in) entry.pinned_in = mail.pinned_in
  if (mail.reactions) entry.reactions = mail.reactions
  if (mail.duplicates) entry.duplicates = mail.duplicates.map(copyEntry)
  return entry
}

/**
 * The conversation open_conversation answers for `mails`, as a test hands them over: every one
 * listed in the index, and every one's content sent with it, whole.
 */
export const openedFrom = (mails: Partial<Mail>[], threadId?: string): OpenedConversation => ({
  thread_id: threadId ?? mails[0]?.thread_id ?? '',
  subject: mails[0]?.subject ?? '',
  index: mails.map(entryOf),
  messages: mails.map((mail) => ({
    name: mail.name ?? '',
    id: mail.id ?? '',
    thread_id: mail.thread_id ?? threadId ?? '',
    message_id: mail.message_id ?? null,
    in_reply_to: mail.in_reply_to ?? null,
    from_name: mail.from_name ?? null,
    from_email: mail.from_email ?? '',
    subject: mail.subject ?? null,
    received_at: mail.received_at ?? '',
    has_body: 1,
    clipped: mail.clipped ?? 0,
    reacts_with: [],
    mailing_list: mail.mailing_list ?? 0,
    cannot_react: mail.cannot_react,
    html_body: mail.html_body ?? null,
    text_body: mail.text_body ?? null,
    preview: mail.preview ?? '',
    recipients: mail.recipients ?? [],
    reply_to: mail.reply_to ?? [],
    attachments: (mail.attachments ?? []).map((attachment) => ({
      ...attachment,
      cid: attachment.cid ?? '',
      url: attachment.url ?? null,
    })),
    dsn_blob_id: mail.dsn_blob_id ?? null,
    user_image: mail.user_image,
  })),
})

interface RowsQuery {
  data: unknown
  status: string
  error?: unknown
  isFetching?: boolean
  refetch: () => Promise<unknown>
}

/**
 * A `useQuery` for the conversation that answers with whatever list of messages `rows()` holds, as
 * the thread's own read once answered: what lets a test written about the rows drive the pane.
 */
export const conversationQuery = (
  rows: () => RowsQuery,
  input: () => { thread_id?: string } | false,
  reread?: () => Promise<unknown>,
) => {
  const query = reactive({
    get data() {
      const asked = input()
      const list = rows().data
      // The rows' own thread, as the server's answer names it: a test's rows for one thread are
      // never another's.
      return asked && Array.isArray(list) && list.length
        ? // SAFETY: a test's rows are the messages it hands the pane, as partial mails.
          openedFrom(list as Partial<Mail>[])
        : asked && Array.isArray(list)
          ? openedFrom([], asked.thread_id)
          : undefined
    },
    get status() {
      return rows().status
    },
    get error() {
      return rows().error ?? null
    },
    get isFetching() {
      return !!rows().isFetching
    },
    refetch: async () => {
      const fresh = reread ? await reread() : undefined
      if (Array.isArray(fresh) && fresh.length) rows().data = fresh
      else await rows().refetch()
      return query.data
    },
  })
  return query
}

/**
 * `client.query` for the conversation read again while open (see MailThread's readAgain), answered
 * as `conversationQuery`'s refetch is: with what `reread` hands back, or the rows as they stand.
 */
export const conversationReread =
  (rows: () => RowsQuery, reread?: () => Promise<unknown>) =>
  async (input: { thread_id?: string }) => {
    const fresh = reread ? await reread() : undefined
    if (Array.isArray(fresh) && fresh.length) rows().data = fresh
    else await rows().refetch()
    const list = rows().data
    // SAFETY: a test's rows are the messages it hands the pane, as partial mails.
    return openedFrom(Array.isArray(list) ? (list as Partial<Mail>[]) : [], input.thread_id)
  }
