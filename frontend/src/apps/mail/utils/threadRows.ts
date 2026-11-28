import { api, type OutputOf } from '@/api'
import type { Attachment, Mail, Thread } from '@/apps/mail/types'

type WireThread = OutputOf<typeof api.mail.threads.list>['rows'][number]
// A message as a list sends it: a Drafts row's newest draft, in full (see serialize_mail).
type WireMessage = NonNullable<WireThread['draft_message']>
type SearchRow = OutputOf<typeof api.mail.messages.search>['rows'][number]
function attachmentRow(value: NonNullable<WireMessage['attachments']>[number]): Attachment {
  return {
    ...value,
    filename: value.filename ?? '',
    disposition: value.disposition ?? '',
    // A part with no content id has none (see format_part).
    cid: value.cid ?? '',
    // A received attachment is named by its blob; `url` is only its download link.
    file_url: null,
  }
}
export function mailRow(row: WireMessage): Mail {
  return {
    ...row,
    message_id: row.message_id ?? '',
    from_name: row.from_name ?? '',
    subject: row.subject ?? '',
    preview: row.preview ?? '',
    html_body: row.html_body ?? '',
    text_body: row.text_body ?? '',
    mailboxes: row.mailboxes.map((mailbox) => ({
      ...mailbox,
      mailbox_name: mailbox.mailbox_name ?? '',
    })),
    recipients: row.recipients?.map((recipient) => ({ ...recipient })) ?? [],
    reply_to:
      row.reply_to?.map((address) => ({
        ...address,
        display_name: address.display_name ?? '',
      })) ?? [],
    attachments: row.attachments?.map(attachmentRow) ?? [],
    duplicates: row.duplicates?.map((copy) => ({
      ...copy,
      from_name: copy.from_name ?? '',
      mailboxes: copy.mailboxes.map((mailbox) => ({
        ...mailbox,
        mailbox_name: mailbox.mailbox_name ?? '',
      })),
    })),
    user_image: row.user_image ?? undefined,
  }
}
export function threadRow(row: WireThread | SearchRow, account: string): Thread {
  return {
    ...row,
    account: row.account ?? account,
    account_name: row.account_name,
    inbox: row.inbox ?? undefined,
    sent: row.sent ?? undefined,
    archive: row.archive ?? undefined,
    trash: row.trash ?? undefined,
    from_name: row.from_name ?? '',
    participants: row.participants.map((participant) => ({ ...participant })),
    filed_in: row.filed_in.map((mailbox) => ({
      ...mailbox,
      mailbox_name: mailbox.mailbox_name ?? '',
    })),
    draft_message: 'draft_message' in row && row.draft_message ? mailRow(row.draft_message) : null,
    before_draft:
      'before_draft' in row && row.before_draft
        ? {
            ...row.before_draft,
            from_name: row.before_draft.from_name ?? '',
            from_email: row.before_draft.from_email ?? '',
            recipients: row.before_draft.recipients.map((recipient) => ({ ...recipient })),
          }
        : null,
    match_copies:
      'match_copies' in row
        ? row.match_copies.map((copy) => ({
            ...copy,
            from_name: copy.from_name ?? '',
            mailboxes: copy.mailboxes.map((mailbox) => ({
              ...mailbox,
              mailbox_name: mailbox.mailbox_name ?? '',
            })),
          }))
        : undefined,
    mailboxes: row.mailboxes.map((mailbox) => ({
      ...mailbox,
      mailbox_name: mailbox.mailbox_name ?? '',
    })),
    attachments: row.attachments.map(attachmentRow),
    recipients: row.recipients.map((recipient) => ({ ...recipient })),
    user_image: row.user_image ?? undefined,
    draft: 'draft' in row ? row.draft : 0,
    junk: 'junk' in row ? row.junk : 0,
    flagged: 'flagged' in row ? row.flagged : 0,
    pinned: 'pinned' in row ? row.pinned : 0,
  }
}
