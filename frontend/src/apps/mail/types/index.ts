import type { GetUserInfoOutput } from '../client/generated'

export * from './doctypes'
export type Identity = import('../client/generated').GetIdentitiesOutput[number]
export type SieveScript = import('../client/generated').GetSieveScriptsOutput[number]

// What happens to a sender when one of their messages is marked as Junk (JMAP Account).

// A screened sender: how their future mail is handled. 'Spam' blocks them, filing it into Junk;
// 'Accepted' lets it reach the inbox. (Doctype: Screened Email Address.)
export type ScreeningAction = 'Spam' | 'Accepted'
export interface ScreenedAddress {
  email: string
  action: ScreeningAction
  creation: string
  modified: string
}

// A JMAP push subscription (virtual doctype: Push Subscription). Each one registers a device/client
// with the JMAP server so it receives StateChange notifications. `name` is `user|id` and is the row
// key used by bulk_delete. `types` is a JSON string of the data types the client subscribes to.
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

// How a message's body is shown in the dark theme, when the remap onto the dark canvas applies
// to it: remapped (`adapted`), or with the sender's own colours on a light canvas (`asSent`).
export type BodyView = 'adapted' | 'asSent'

// Everyone who has written in a thread, in the order they first wrote. Derived from the thread's own
// messages rather than served with it (see utils/participants), `is_self` included.
export interface ThreadParticipant {
  name: string
  email: string
  is_self: boolean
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
  /** From a sender nobody has allowed or denied yet: waiting in the Inbox, marked new. */
  unscreened?: 0 | 1
  /** The folders it is pinned in, by id: each holds the conversation at its top while it is in
   * there (see suite/mail/pins.py). */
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
  // Set on a bounce: the blob id of its message/delivery-status part (see DeliveryStatusBanner).
  dsn_blob_id?: string | null
  // The other copies of this same message the account holds, and the reactions folded onto it — see
  // MailCopy.
  duplicates?: MailCopy[]
  // The reactions this message has collected, each a mail of its own that the server folds out of
  // the thread (see collapse_reactions).
  reactions?: MailReaction[]
  // Why this message can't be reacted to, in words for the reader (see reaction_refusal).
  cannot_react?: string | null
  user_image?: string
  /** The message it answers, by Message-ID. */
  in_reply_to?: string | null
  mailing_list?: 0 | 1
  /** 0 while only its header is held: its content comes with the fold or the open (see conversationContent). */
  has_body?: 0 | 1
  /** Its HTML was cut to keep the read small; "View entire message" reads the rest. */
  clipped?: 0 | 1
  collapsed?: boolean
  show?: boolean
}

/** One person's reaction to a message with one emoji. Reactions add up, so a person can have several. */
export interface MailReaction {
  emoji: string
  from_name: string | null
  from_email: string | null
}

/**
 * One of the copies a message left in the account, stripped to what acting on it takes.
 *
 * Mail you send to yourself lands twice: the copy saved in Sent and the one delivery filed. The
 * thread shows a single message for the pair (the server picks it — see collapse_duplicate_copies)
 * and hangs the copies it stands in for off it, so an action can still reach them. A body is never
 * copied here; it is the same message.
 */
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
/** Someone to write to: the address, and the name the chip shows when there is one. */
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
  // The account the draft belongs to, when it is reopened somewhere that is not that account's own
  // pane — a discard undone from another account's thread. Not saved: the composer acts in it.
  account?: string
  // The draft has been in a composer already — a reply popped out of its thread, handed over as
  // it stood — so its body is what was written there, signature and all.
  composed?: boolean
  // Brought back by Undo as it stood in the editor, which may be ahead of the server — the last few
  // keystrokes before the discard, or a draft never saved at all. It opens unsaved, and is saved.
  restored?: boolean
}
export interface Thread {
  name: string
  account: string
  // Populated by the cross-account views (the unified folders' get_unified_threads and search's
  // search_mails): the owning account's display name, the mailbox the row was listed from and the
  // account's Archive/Trash mailbox ids, so a merged row can be opened in / acted on within the
  // correct JMAP account.
  account_name?: string
  view_mailbox?: string
  inbox?: string
  sent?: string
  archive?: string
  trash?: string
  // A search result's newest matching message, which the row describes and the thread opens on.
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
  /** From a sender nobody has allowed or denied yet: waiting in the Inbox, marked new. */
  unscreened?: 0 | 1
  /** The senders of the thread's unscreened mail, in the order they first wrote. */
  unscreened_senders?: string[]
  /** Held at the top of the folder it is listed from, which takes pins (see takesPins). */
  pinned?: 0 | 1
  /** Back from waiting, and held near the top of the Inbox until removed. */
  returned?: 0 | 1
  /** Of the returned: your own mail nobody answered, back to chase. */
  no_reply?: 0 | 1
  /** On the Snoozed list: when it comes back, a UTC `...Z` time. */
  snoozed_until?: string | null
  /** Of the returned, while its snooze is kept: when it was snoozed, a UTC `...Z` time. */
  snoozed_at?: string | null
  /** And when it came back. */
  returned_at?: string | null
  /** On the Sent list: when you are reminded if nobody answers, a UTC `...Z` time. */
  remind_at?: string | null
  attachments: Attachment[]
  user_image?: string
  /**
   * What the row says of its messages, which it doesn't carry (see suite/mail/row_summary.py):
   * everyone who wrote, in the order they first wrote, the first ten of them.
   */
  participants: Omit<ThreadParticipant, 'is_self'>[]
  participant_count: number
  message_count: number
  latest_received_at: string | null
  /** `name|address`, lowercased, of a conversation one sender wrote alone: what a stack goes by. */
  lone_sender: string | null
  /** The folders the mail you received is in, or your own mail's where there is no other. */
  filed_in: Mailbox[]
  /** Where any copy is, and where one is and nowhere else: what the Folders menu ticks. */
  folder_ids: string[]
  sole_folder_ids: string[]
  holds_received: 0 | 1
  can_archive: 0 | 1
  can_unarchive: 0 | 1
  draft_ids: string[]
  /** Of a row led by a draft: what it says once the draft is discarded, from the message before. */
  before_draft?: Pick<Thread, 'from_name' | 'from_email' | 'preview' | 'recipients'> | null
  /** In Drafts, the row's newest draft in full: it opens its composer from the list. */
  draft_message?: Mail | null
  /** A search's: the copies of the message it found, which the row's actions reach (D4). */
  match_copies?: MailCopy[]
}
export type MailboxData = import('../client/generated').GetMailboxesOutput[number]

/** One folder across all of the user's accounts, as get_unified_folders merges it. */
export type UnifiedFolder = import('../client/generated').GetUnifiedFoldersOutput[number]
export interface QuotaUsage {
  total: number
  used: number
  available: number
  used_percentage: number
  available_percentage: number
  unlimited: boolean
}
