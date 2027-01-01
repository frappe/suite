import type { GetUserInfoOutput } from '../client/generated'

export * from './doctypes'
export type Identity = import('../client/generated').GetIdentitiesOutput[number]
export type SieveScript = import('../client/generated').GetSieveScriptsOutput[number]

export type ScreeningAction = 'Spam' | 'Accepted'
export interface ScreenedAddress {
  email: string
  action: ScreeningAction
  creation: string
  modified: string
}

export type PushSubscription = import('../client/generated').FetchPushSubscriptionsOutput[number]

export type User = NonNullable<import('../client/generated').GetUserInfoOutput>
export type UserAccount = User['accounts'][number]
export interface UserResource {
  data: User
  refetch(): Promise<GetUserInfoOutput | undefined>
}
export interface Recipient {
  type: 'To' | 'Cc' | 'Bcc'
  email: string
  display_name: string | null
}

export type BodyView = 'adapted' | 'asSent'

export interface ThreadParticipant {
  name: string
  email: string
  is_self: boolean
  unread?: boolean
  first?: boolean
}
export interface Mailbox {
  mailbox: string
  mailbox_id: string
  mailbox_name: string
}
export interface Attachment {
  filename: string
  blob_id: string
  type: string
  size: number | string
  file_url: string | null
  disposition: string
  cid?: string
}
export interface Mail {
  name: string
  message_id: string
  id: string
  thread_id: string
  from_name: string
  from_email: string
  subject: string
  preview: string
  html_body: string
  text_body: string
  received_at: string
  draft: 0 | 1
  flagged: 0 | 1
  seen: 0 | 1
  junk: 0 | 1
  unscreened?: 0 | 1
  pinned_in?: string[]
  mailboxes: Mailbox[]
  recipients: Recipient[]
  groupedRecipients?: {
    to: Recipient[]
    cc: Recipient[]
    bcc: Recipient[]
  }
  reply_to: {
    display_name: string
    email: string
  }[]
  attachments: Attachment[]
  dsn_blob_id?: string | null
  duplicates?: MailCopy[]
  reactions?: MailReaction[]
  cannot_react?: string | null
  user_image?: string
  in_reply_to?: string | null
  mailing_list?: 0 | 1
  has_body?: 0 | 1
  clipped?: 0 | 1
  collapsed?: boolean
  show?: boolean
}

export interface MailReaction {
  emoji: string
  from_name: string | null
  from_email: string | null
}

export type MailCopy = Pick<
  Mail,
  | 'name'
  | 'id'
  | 'thread_id'
  | 'from_name'
  | 'from_email'
  | 'received_at'
  | 'mailboxes'
  | 'seen'
  | 'junk'
  | 'flagged'
  | 'draft'
>
export interface DraftRecipient {
  email: string
  display_name?: string
  image?: string
}
export type MailRecipient = Pick<DraftRecipient, 'email' | 'display_name'>
export interface ComposeMailData {
  name?: string
  id?: string
  from_email?: string
  to?: DraftRecipient[]
  cc?: DraftRecipient[]
  bcc?: DraftRecipient[]
  subject?: string
  quoted_content?: string
  html_body?: string
  attachments?: Attachment[]
  in_reply_to?: string
  in_reply_to_id?: string
  forwarded_from_id?: string
  type?: 'reply' | 'replyAll' | 'forward'
  account?: string
  composed?: boolean
  restored?: boolean
  minimised?: boolean
  draft_key?: string
  saved_at?: string
}
export interface Thread {
  name: string
  account: string
  account_name?: string
  view_mailbox?: string
  inbox?: string
  sent?: string
  archive?: string
  trash?: string
  match_id?: string
  id: string
  thread_id: string
  from_name: string
  from_email: string
  subject: string | null
  preview: string | null
  received_at: string
  mailboxes: Mailbox[]
  recipients: Recipient[]
  seen: 0 | 1
  draft: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  unscreened?: 0 | 1
  unscreened_senders?: string[]
  pinned?: 0 | 1
  returned?: 0 | 1
  no_reply?: 0 | 1
  snoozed_until?: string | null
  snoozed_at?: string | null
  returned_at?: string | null
  remind_at?: string | null
  attachments: Attachment[]
  user_image?: string
  participants: Omit<ThreadParticipant, 'is_self'>[]
  participant_count: number
  message_count: number
  latest_received_at: string | null
  lone_sender: string | null
  filed_in: Mailbox[]
  folder_ids: string[]
  sole_folder_ids: string[]
  holds_received: 0 | 1
  can_archive: 0 | 1
  can_unarchive: 0 | 1
  draft_ids: string[]
  before_draft?: Pick<Thread, 'from_name' | 'from_email' | 'preview' | 'recipients'> | null
  draft_message?: Mail | null
  match_copies?: MailCopy[]
  acting?: import('../client/generated').Acting | null
}
export type MailboxData = import('../client/generated').GetMailboxesOutput[number]

export type UnifiedFolder = import('../client/generated').GetUnifiedFoldersOutput[number]
export interface QuotaUsage {
  total: number
  used: number
  available: number
  used_percentage: number
  available_percentage: number
  unlimited: boolean
}
