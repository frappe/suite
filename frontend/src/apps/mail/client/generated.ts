// Generated from src/apps/mail/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'mail',
  '/api/suite/mail/',
  () => import('./validators'),
)

export type AccountUnread = { name: string; unread: number; personal: boolean }

export type AccountRequest = {
  backup_email: string | null
  account: string | null
  is_verified: 0 | 1
  is_expired: 0 | 1
  workspace_name: string
  workspace_logo: string
  invited_by_name: string
  invited_by_image: string | null
  invited_by_email: string
  is_admin: 0 | 1
  sets_up_site: 0 | 1
  expires_at: string | null
}

export type Option = { value: string; label: string }

export type AccountChanges = {
  create_contacts_after_email_submit?: 0 | 1
  destroy_email_after_submit?: 0 | 1
  destroy_newsletter_after_submit?: 0 | 1
  keep_forwarded_email_in_thread?: 0 | 1
  block_remote_images?: 0 | 1
  on_block_old_mail?: 'Ask' | 'Move to Junk' | 'Keep'
  default_outgoing_email?: string | null
}

export type AccountImport = {
  name: string
  account: string
  source: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  provider: 'Gmail' | 'Outlook' | 'iCloud' | 'Yahoo' | 'Other'
  authentication: 'Password' | 'OAuth' | 'Access Token' | 'Service Account'
  email_address: string
  status: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  stage: ('Reading' | 'Copying') | ''
  failure:
    | (
        | 'Provider Refused'
        | 'Address Refused'
        | 'Unreachable'
        | 'File Refused'
        | 'Incomplete'
        | 'Timed Out'
        | 'No Room'
        | 'Unexpected'
      )
    | ''
  results: Array<Result>
  progress: number
  messages_found: number
  messages_read: number
  messages_written: number
  seconds_left: number | null
  retries_left: number
  can_resume: boolean
  is_upload: boolean
  creation: string
  completed_at: string | null
}

export type ProviderOption = {
  provider: 'Gmail' | 'Outlook' | 'iCloud' | 'Yahoo' | 'Other'
  authentications: Array<'Password' | 'OAuth' | 'Access Token' | 'Service Account'>
}

export type Result = {
  type:
    | 'Mailboxes'
    | 'Emails'
    | 'Calendars'
    | 'Calendar events'
    | 'Address books'
    | 'Contact cards'
    | 'Sieve scripts'
  copied: number
  skipped: number
  failed: number
}

export type SourceOption = {
  source: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  providers: Array<ProviderOption>
  authentications: Array<'Password' | 'OAuth' | 'Access Token' | 'Service Account'>
  default_port: number | null
  is_upload: boolean
}

export type AccountExport = {
  name: string
  account: string
  status: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  stage: ('Reading' | 'Packing') | ''
  failure: ('Timed Out' | 'No Room' | 'Unexpected') | ''
  contents: Array<'Mail' | 'Calendars' | 'Contacts' | 'Filters'>
  progress: number
  messages_found: number
  messages_read: number
  messages: number
  events: number
  contacts: number
  filters: number
  items_failed: number
  size: number
  is_downloadable: boolean
  retries_left: number
  creation: string
  completed_at: string | null
  expires_at: string | null
}

export type Address = { display_name: string | null; email: string }

export type Signature = {
  name: string
  signature_name: string
  html_body: string | null
  identities: Array<string>
}

export type BookMembership = {
  address_book: string
  address_book_id: string
  address_book_name: string | null
}

export type Email = {
  address: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type Phone = {
  number: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type PostalAddress = {
  idx?: number
  type?: string | null
  street?: string | null
  locality?: string | null
  region?: string | null
  postcode?: string | null
  country?: string | null
  time_zone?: string | null
  contexts?: string | null
}

export type CardChanges = {
  full_name?: string | null
  kind?: string | null
  emails?: Array<Email>
  phones?: Array<Phone>
  addresses?: Array<PostalAddress>
  address_books?: Array<BookMembership>
}

export type BookChanges = {
  _name?: string
  description?: string | null
  sort_order?: number
  default?: boolean | (0 | 1)
  subscribed?: boolean | (0 | 1)
}

export type UserAccount = {
  account: string
  id: string
  _name: string | null
  is_personal: boolean
  in_mail: boolean
  in_calendar: boolean
  jmap_account: string | null
  default_outgoing_email: string | null
  enable_screening: boolean
  block_remote_images: boolean
  on_block_old_mail: string
}

export type UserInfo = {
  name: string
  email: string
  full_name: string
  first_name: string | null
  last_name: string | null
  enabled: 0 | 1
  user_image: string | null
  user_type: string
  username: string | null
  api_key: string | null
  time_zone: string
  system_time_zone: string
  group_by_date: 0 | 1
  show_reading_pane: 0 | 1
  undo_send_period: string | null
  user_settings: string
  is_suite_admin: boolean
  is_system_manager: boolean
  is_jmap_configured: boolean
  max_attachment_size: number
  inbox_tabs: Array<'primary' | 'updates' | 'forums' | 'promotions' | 'social'>
  split_inbox: 0 | 1
  all_mail_tab: 0 | 1
  notify_categories: Array<'updates' | 'forums' | 'promotions' | 'social'>
  notify_unknown_senders: 0 | 1
  email_classification: boolean
  has_mail_directory: boolean
  accounts: Array<UserAccount>
}

export type UnifiedFolder = {
  slug: string
  name: string
  role: string | null
  unread_threads: number
  unread_by_account: { [key: string]: number }
  accounts: Array<string>
  icon: string | null
  color: ('Gray' | 'Blue' | 'Green' | 'Amber' | 'Red' | 'Purple') | null
}

export type AutomationRules = {
  emails_from: string
  subject_contains: string
  match_if: 'any' | 'all'
  mark_as_read: boolean
  add_star: boolean
}

export type Mailbox = {
  name: string
  id: string
  _name: string
  role:
    | ('inbox' | 'sent' | 'drafts' | 'trash' | 'junk' | 'archive' | 'important' | 'snoozed')
    | null
  total_emails: number
  total_threads: number
  unread_threads: number
  slug: string | null
  subscribed: boolean
  icon?: string | null
  color?: ('Gray' | 'Blue' | 'Green' | 'Amber' | 'Red' | 'Purple') | null
  disable_push_notification?: 0 | 1
  automation_rules?: AutomationRules | null
}

export type Identity = {
  name: string
  account: string
  id: string
  _name: string
  email: string
  bcc: Array<Address>
  reply_to: Array<Address>
  html_signature: string
  text_signature: string
  may_delete: 0 | 1
  owner: string
  modified_by: string
  creation: string
  modified: string
}

export type ParticipantIdentity = {
  name: string
  account: string
  id: string
  _name: string
  email: string
  default: 0 | 1
  owner: string
  modified_by: string
  creation: string
  modified: string
}

export type AddressBook = { name: string; id: string; _name: string; default: 0 | 1 }

export type ScreenedAddress = {
  email: string
  action: 'Spam' | 'Accepted'
  creation: string
  modified: string
}

export type SieveScript = {
  name: string
  account: string
  id: string
  _name: string
  active: 0 | 1
  blob_id: string
  content: string
  read_only: boolean
  creation: string
  modified: string
}

export type DomainRow = {
  id: string
  name: string
  description: string
  status: 'Active' | 'Pending Verification' | 'Disabled'
  is_enabled: boolean
  catch_all_address: string
  sub_addressing: boolean
  allow_relaying: boolean
  is_verified: boolean
  is_hosted: boolean
  last_verified_at: string | null
  created_at: string | null
}

export type MemberRow = {
  name: string
  email: string
  full_name: string
  user_image: string | null
  last_active: string | null
  enabled: boolean
  account: string | null
  is_admin: boolean
  quota_gb: number | null
  used_bytes: number | null
}

export type InviteRow = {
  name: string
  account: string
  is_admin: 0 | 1
  backup_email: string | null
  invited_by: string
  is_verified: 0 | 1
  status: 'Pending' | 'Accepted' | 'Expired' | 'Setup failed'
}

export type GroupRow = {
  id: string
  name: string
  email: string
  description: string | null
  disable_receiving: boolean
  quota_gb: number
  used_bytes: number | null
  created_at: string | null
}

export type MailingListRow = {
  id: string
  name: string
  email: string
  description: string | null
  recipient_count: number
}

export type RecipientRow = { email: string; enabled: boolean }

export type DmarcPolicy = {
  domain?: string
  testing_mode?: boolean
  adkim?: string | null
  aspf?: string | null
  p?: string | null
  sp?: string | null
  pct?: number
  fo?: string
}

export type DmarcRow = {
  id: string
  domain: string | null
  reporter: string | null
  reporter_email: string | null
  report_id: string | null
  subject: string | null
  to: Array<string>
  date_range_begin: string | null
  date_range_end: string | null
  received_at: string | null
  reports: number
  version: number | null
  policy: DmarcPolicy
  errors: string | null
  pass_rate: number | null
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
}

export type TlsRow = {
  id: string
  domain: string | null
  reporter: string | null
  reporter_email: string | null
  report_id: string | null
  subject: string | null
  to: Array<string>
  date_range_begin: string | null
  date_range_end: string | null
  received_at: string | null
  reports: number
  contact_info: string | null
  policy_types: Array<string>
  successful: number
  failed: number
  sessions: number
  success_rate: number | null
}

export type AttachedFile = { name: string; file_name: string; file_url: string; file_size: number }

export type RecentThread = {
  thread_id: string
  subject: string | null
  received_at: string
  mailboxes: Array<RecentThreadMailbox>
}

export type RecentThreadMailbox = { mailbox_id: string }

export type EmailSuggestion = { name: string | null; email: string; user_image?: string | null }

export type ZipAttachment = { blob_id: string; filename?: string | null }

export type MailClientConfig = {
  protocol: string
  hostname: string
  port: number
  connection_security: string
}

export type AutomationRulesInput = {
  emails_from: string
  subject_contains: string
  match_if: 'any' | 'all'
  mark_as_read: boolean | (0 | 1)
  add_star: boolean | (0 | 1)
}

export type MemberOutcome = { user: string; success: boolean; error: string | null }

export type AddressRef = { id: string; name: string; email: string }

export type DnsGroup = { key: string; label: string; description: string; is_mandatory: boolean }

export type DnsRecord = {
  type: string | null
  host: string
  fqdn: string | null
  value: string
  priority: number | null
  weight: number | null
  port: number | null
  ttl: number | null
  category: string | null
  group: string | null
  is_mandatory: boolean
  is_verified: boolean
  last_checked_at: string | null
}

export type OwnershipRecord = { type: string; host: string; fqdn: string; value: string }

export type AccountAddress = {
  email: string
  description: string | null
  is_primary: boolean
  enabled: boolean
}

export type GroupMember = { id: string; name: string; email: string; user: string | null }

export type Quota = {
  total: number
  used: number
  available: number
  used_percentage: number
  available_percentage: number
  unlimited: boolean
}

export type Domain = {
  id: string
  name: string
  description: string
  status: 'Active' | 'Pending Verification' | 'Disabled'
  is_enabled: boolean
  catch_all_address: string
  sub_addressing: boolean
  allow_relaying: boolean
  is_verified: boolean
  is_hosted: boolean
  last_verified_at: string | null
  created_at: string | null
  dns_record_groups: Array<DnsGroup>
  dns_records: Array<DnsRecord>
}

export type Credential = {
  id: string
  description: string
  created_at: string | null
  expires_at: string | null
  is_suite_login: boolean
}

export type AuthenticationResult = {
  domain?: string
  selector?: string
  scope?: string
  result?: string
}

export type DmarcRecord = {
  source_ip: string | null
  count: number
  disposition: string | null
  dkim: string | null
  spf: string | null
  header_from: string | null
  envelope_from: string | null
  envelope_to: string | null
  override_reasons: string | null
  dkim_results: Array<AuthenticationResult>
  spf_results: Array<AuthenticationResult>
}

export type DmarcDomain = {
  reports: number
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  pass_rate: number | null
  domain: string | null
}

export type DmarcReporter = {
  reports: number
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  pass_rate: number | null
  reporter: string | null
}

export type DmarcSource = {
  reports: number
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  pass_rate: number | null
  source_ip: string | null
}

export type DmarcTotals = {
  reports: number
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  pass_rate: number | null
}

export type TlsFailure = {
  result_type: string | null
  count: number
  policy_type: string | null
  policy_domain: string | null
  sending_mta_ip: string | null
  receiving_mx_hostname: string | null
  receiving_mx_helo: string | null
  receiving_ip: string | null
  failure_reason_code: string | null
  additional_information: string | null
}

export type TlsPolicy = {
  policy_type: string | null
  policy_domain: string | null
  mx_hosts: Array<string>
  policy_strings: Array<string>
  successful: number
  failed: number
}

export type FailureType = { result_type: string | null; reports: number; failed: number }

export type TlsDomain = {
  reports: number
  sessions: number
  successful: number
  failed: number
  success_rate: number | null
  domain: string | null
}

export type TlsReporter = {
  reports: number
  sessions: number
  successful: number
  failed: number
  success_rate: number | null
  reporter: string | null
}

export type TlsTotals = {
  reports: number
  sessions: number
  successful: number
  failed: number
  success_rate: number | null
}

export type AttentionDomain = { name: string; status: string; last_verified_at: string | null }

export type DisabledAccount = { name: string; email: string; full_name: string }

export type InviteCount = { pending: number; expiring_soon: number; expired: number }

export type Limits = {
  max_domains?: number
  max_accounts?: number
  max_groups?: number
  max_mailing_lists?: number
  max_disk_gb?: number
}

export type MemberCount = { total: number; disabled: number }

export type RecentAccount = {
  name: string
  email: string
  full_name: string
  user_image: string | null
  enabled: boolean
  joined_on: string | null
}

export type Site = {
  site: string | null
  title: string | null
  status: string | null
  cluster: string | null
  mail_hostname: string | null
  jmap_url: string | null
  contact_email: string | null
}

export type Storage = { used_bytes: number | null; max_gb: number | null }

export type Workspace = { name: string | null; logo: string | null }

export type ContactFilter = {
  text?: string
  email?: string
  name?: string
  inAddressBook?: string
  notInAddressBook?: string
  kind?: string
  hasEmail?: boolean
  operator?: string
  conditions?: Array<ContactFilter>
}

export type ContactSummary = {
  id: string
  full_name: string | null
  kind: string | null
  emails: Array<Email>
}

export type RecipientContact = {
  full_name: string | null
  email: string | null
  user_image: string | null
}

export type Acting = {
  token: string
  action: string
  mailbox: string | null
  state: 'running' | 'done' | 'failed' | 'undoing' | 'undone'
  done: number
  total: number
}

export type Attachment = {
  filename: string | null
  type: string
  size: number
  blob_id: string
  disposition: string | null
  cid: string | null
  url: string | null
  part_id?: string | null
  charset?: string | null
  language?: string | null
  location?: string | null
}

export type BeforeDraft = {
  from_name: string | null
  from_email: string | null
  preview: string
  recipients: Array<Recipient>
}

export type Copy = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<MailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
}

export type MailboxRef = { mailbox: string; mailbox_id: string; mailbox_name: string | null }

export type Message = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<MailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
  message_id: string | null
  in_reply_to: string | null
  pinned_in?: Array<string>
  reacts_with: Array<string>
  reactions?: Array<Reaction>
  subject: string | null
  has_body: 0 | 1
  mailing_list?: 0 | 1
  cannot_react?: string | null
  html_body?: string | null
  text_body?: string | null
  preview?: string
  recipients?: Array<Recipient>
  reply_to?: Array<ReplyAddress>
  attachments?: Array<Attachment>
  dsn_blob_id?: string | null
  duplicates?: Array<Copy>
  user_image?: string | null
}

export type Participant = { name: string; email: string; unread: boolean; first: boolean }

export type Reaction = { emoji: string; from_name: string | null; from_email: string | null }

export type Recipient = { type: 'To' | 'Cc' | 'Bcc'; email: string; display_name: string | null }

export type ReplyAddress = { email: string; display_name: string | null }

export type Thread = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<MailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
  account?: string
  account_name?: string
  view_mailbox?: string
  inbox?: string | null
  sent?: string | null
  archive?: string | null
  trash?: string | null
  match_id?: string
  reaction_only?: 0 | 1
  unscreened_senders?: Array<string>
  pinned?: 0 | 1
  returned?: 0 | 1
  no_reply?: 0 | 1
  snoozed_until?: string | null
  snoozed_at?: string | null
  returned_at?: string | null
  remind_at?: string | null
  subject: string | null
  preview: string
  recipients: Array<Recipient>
  attachments: Array<Attachment>
  user_image?: string | null
  participants: Array<Participant>
  participant_count: number
  message_count: number
  latest_received_at: string | null
  lone_sender: string | null
  filed_in: Array<MailboxRef>
  folder_ids: Array<string>
  sole_folder_ids: Array<string>
  holds_received: 0 | 1
  can_archive: 0 | 1
  can_unarchive: 0 | 1
  draft_ids: Array<string>
  acting?: Acting | null
  before_draft?: BeforeDraft | null
  draft_message?: Message | null
}

export type TabCount = {
  category: 'primary' | 'updates' | 'forums' | 'promotions' | 'social'
  unread_threads: number
  newest: Array<TabMail>
}

export type TabMail = { received_at: string; from_name: string | null; from_email: string }

export type ClearedMail = { account: string; ids: Array<string>; mails?: Array<Membership> }

export type Membership = { id: string; mailbox_ids: Array<string>; junk: number }

export type CopyEntry = {
  id: string
  received_at: string
  seen: 0 | 1
  draft: 0 | 1
  flagged: 0 | 1
  junk: 0 | 1
  mailbox_ids: Array<string>
}

export type IndexEntry = {
  id: string
  received_at: string
  seen: 0 | 1
  draft: 0 | 1
  flagged: 0 | 1
  junk: 0 | 1
  mailbox_ids: Array<string>
  unscreened: 0 | 1
  pinned_in?: Array<string>
  reactions?: Array<Reaction>
  duplicates?: Array<CopyEntry>
}

export type MessageContent = {
  name: string
  id: string
  thread_id: string
  message_id: string | null
  in_reply_to: string | null
  from_name: string | null
  from_email: string
  subject: string | null
  received_at: string
  has_body: 0 | 1
  clipped: 0 | 1
  reacts_with: Array<string>
  mailing_list: 0 | 1
  cannot_react?: string | null
  html_body: string | null
  text_body: string | null
  preview: string
  recipients: Array<Recipient>
  reply_to: Array<ReplyAddress>
  attachments: Array<Attachment>
  dsn_blob_id: string | null
  user_image?: string | null
}

export type SearchFilter = {
  text?: string
  from?: string
  to?: string
  cc?: string
  bcc?: string
  with?: string
  subject?: string
  body?: string
  before?: string
  after?: string
  inMailbox?: string
  inMailboxOtherThan?: Array<string>
  hasAttachment?: boolean | string
  isRead?: boolean | string
  hasKeyword?: string
  notKeyword?: string
  someInThreadHaveKeyword?: string
  minSize?: number
  maxSize?: number
  operator?: string
  conditions?: Array<SearchFilter>
  all_accounts?: string | boolean
}

export type SearchRow = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<MailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
  account?: string
  account_name?: string
  view_mailbox?: string
  inbox?: string | null
  sent?: string | null
  archive?: string | null
  trash?: string | null
  match_id: string
  reaction_only?: 0 | 1
  unscreened_senders?: Array<string>
  pinned?: 0 | 1
  returned?: 0 | 1
  no_reply?: 0 | 1
  snoozed_until?: string | null
  snoozed_at?: string | null
  returned_at?: string | null
  remind_at?: string | null
  subject: string | null
  preview: string
  recipients: Array<Recipient>
  attachments: Array<Attachment>
  user_image?: string | null
  participants: Array<Participant>
  participant_count: number
  message_count: number
  latest_received_at: string | null
  lone_sender: string | null
  filed_in: Array<MailboxRef>
  folder_ids: Array<string>
  sole_folder_ids: Array<string>
  holds_received: 0 | 1
  can_archive: 0 | 1
  can_unarchive: 0 | 1
  draft_ids: Array<string>
  acting?: Acting | null
  before_draft?: BeforeDraft | null
  draft_message?: Message | null
  match_copies: Array<Copy>
}

export type MimeField = { label: string; value: string | null; description?: string }

export type UnsubscribeOption = {
  one_click: string | null
  mailto: string | null
  link: string | null
  unsubscribed: boolean
}

export type DeliveryRecipient = {
  email: string
  action: string
  status: string
  diagnostic_code: string
  reason: string
  remote_mta: string
  will_retry_until: string
}

export type DraftAttachment = {
  filename?: string
  file_url?: string | null
  blob_id?: string
  type?: string
  size?: number | string
  disposition?: string | null
  cid?: string
}

export type RecipientInput = { email: string; display_name?: string | null }

export type RefusedRecipient = { email: string; smtp_reply: string; suppressed: boolean }

export type Waited = { until: string; ids: Array<string> }

export type ThreadRef = { account: string; thread_id: string }

export type ShownFolder = { mailbox: string; mailbox_id: string; mailbox_name: string }

export type DeliveryError = { email: string | null; reason: string }

export type RecipientState = {
  email: string | null
  status:
    | 'failed'
    | 'retrying'
    | 'queued'
    | 'scheduled'
    | 'cancelled'
    | 'sent'
    | 'delivered'
    | 'displayed'
  reason: string | null
  smtp_reply: string | null
  suppressed: boolean
  delivered: string | null
  displayed: string | null
  retries: number | null
  next_retry: string | null
}

export type Submission = {
  id: string
  email_id: string | null
  thread_id: string | null
  send_at: string | null
  undo_status: ('pending' | 'final' | 'canceled') | null
  status:
    | 'failed'
    | 'retrying'
    | 'queued'
    | 'scheduled'
    | 'cancelled'
    | 'sent'
    | 'delivered'
    | 'displayed'
  retries: number | null
  recipients_status: Array<RecipientState>
  delivery_errors: Array<DeliveryError>
  subject: string | null
  from_name: string | null
  from_email: string | null
  recipients: Array<Recipient>
  email_deleted: boolean
}

export type Subscription = {
  user: string
  id: string
  name: string
  device_client_id: string
  this_site: boolean
  expires: string | null
  types: string
  creation: string
  modified: string
}

export type InboxSummaryInput = Record<string, never>

export type InboxSummaryOutput = { unread: number; accounts: Array<AccountUnread> }

export type GetAccountRequestInput = { request_key: string }

export type GetAccountRequestOutput = AccountRequest | null

export type GetAccountSetupOptionsInput = { request_key: string }

export type GetAccountSetupOptionsOutput = { locales: Array<Option>; time_zones: Array<Option> }

export type CreateAccountInput = {
  first_name: string
  last_name: string
  password: string
  locale?: string | null
  time_zone?: string | null
  request_key: string
}

export type CreateAccountOutput = null

export type RegionalPreferencesInput = Record<string, never>

export type RegionalPreferencesOutput = {
  locale: string
  time_zone: string
  locales: Array<Option>
  time_zones: Array<Option>
}

export type UpdateRegionalPreferencesInput = { locale: string; time_zone: string }

export type UpdateRegionalPreferencesOutput = null

export type CredentialsInput = Record<string, never>

export type CredentialsOutput = {
  server_url: string | null
  username: string | null
  backup_email: string | null
  has_password: boolean
}

export type UpdateCredentialsInput = {
  username: string | null
  backup_email: string | null
  app_password?: string
}

export type UpdateCredentialsOutput = null

export type UpdatePreferencesInput = {
  group_by_date?: 0 | 1
  show_reading_pane?: 0 | 1
  undo_send_period?: '5' | '10' | '20' | '30'
  inbox_tabs?: Array<'primary' | 'updates' | 'forums' | 'promotions' | 'social'>
  split_inbox?: 0 | 1
  all_mail_tab?: 0 | 1
  notify_categories?: Array<'updates' | 'forums' | 'promotions' | 'social'>
  notify_unknown_senders?: 0 | 1
}

export type UpdatePreferencesOutput = null

export type AccountPreferencesInput = { account: string }

export type AccountPreferencesOutput = {
  create_contacts_after_email_submit: 0 | 1
  destroy_email_after_submit: 0 | 1
  destroy_newsletter_after_submit: 0 | 1
  keep_forwarded_email_in_thread: 0 | 1
  enable_screening: 0 | 1
  block_remote_images: 0 | 1
  on_block_old_mail: 'Ask' | 'Move to Junk' | 'Keep'
  default_outgoing_email: string | null
}

export type UpdateAccountPreferencesInput = { account: string; changes: AccountChanges }

export type UpdateAccountPreferencesOutput = null

export type SubscribeMailboxInput = { name: string; subscribed: 0 | 1 }

export type SubscribeMailboxOutput = null

export type GetAccountImportsInput = { account: string }

export type GetAccountImportsOutput = {
  is_available: boolean
  sources: Array<SourceOption>
  redirect_uri: string
  rows: Array<AccountImport>
}

export type GetAccountImportHistoryInput = {
  status?: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  source?: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  start?: number
  page_length?: number
}

export type GetAccountImportHistoryOutput = { items: Array<AccountImport>; total: number }

export type StartAccountImportInput = {
  account: string
  source: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  provider?: 'Gmail' | 'Outlook' | 'iCloud' | 'Yahoo' | 'Other'
  email_address?: string | null
  password?: string | null
  host?: string | null
  port?: number | null
  url?: string | null
  upload_id?: string | null
  authentication?: 'Password' | 'OAuth' | 'Access Token' | 'Service Account'
  act_as?: string | null
}

export type StartAccountImportOutput = {
  name: string
  account: string
  source: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  provider: 'Gmail' | 'Outlook' | 'iCloud' | 'Yahoo' | 'Other'
  authentication: 'Password' | 'OAuth' | 'Access Token' | 'Service Account'
  email_address: string
  status: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  stage: ('Reading' | 'Copying') | ''
  failure:
    | (
        | 'Provider Refused'
        | 'Address Refused'
        | 'Unreachable'
        | 'File Refused'
        | 'Incomplete'
        | 'Timed Out'
        | 'No Room'
        | 'Unexpected'
      )
    | ''
  results: Array<Result>
  progress: number
  messages_found: number
  messages_read: number
  messages_written: number
  seconds_left: number | null
  retries_left: number
  can_resume: boolean
  is_upload: boolean
  creation: string
  completed_at: string | null
}

export type BeginAccountImportSignInInput = {
  account: string
  source: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  provider?: 'Gmail' | 'Outlook' | 'iCloud' | 'Yahoo' | 'Other'
  email_address?: string | null
  host?: string | null
  port?: number | null
  url?: string | null
  authorization_url?: string | null
  token_url?: string | null
  client_id?: string | null
  client_secret?: string | null
  scope?: string | null
}

export type BeginAccountImportSignInOutput = { authorize_url: string }

export type OpenAccountImportUploadInput = { filename: string; size: number }

export type OpenAccountImportUploadOutput = { upload_id: string; received: number }

export type UploadAccountImportChunkInput = {
  offset: number
  upload_id: string
  chunk: unknown
} & { chunk: Blob }

export type UploadAccountImportChunkOutput = { upload_id: string; received: number }

export type ResumeAccountImportInput = { password?: string | null; name: string }

export type ResumeAccountImportOutput = {
  name: string
  account: string
  source: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  provider: 'Gmail' | 'Outlook' | 'iCloud' | 'Yahoo' | 'Other'
  authentication: 'Password' | 'OAuth' | 'Access Token' | 'Service Account'
  email_address: string
  status: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  stage: ('Reading' | 'Copying') | ''
  failure:
    | (
        | 'Provider Refused'
        | 'Address Refused'
        | 'Unreachable'
        | 'File Refused'
        | 'Incomplete'
        | 'Timed Out'
        | 'No Room'
        | 'Unexpected'
      )
    | ''
  results: Array<Result>
  progress: number
  messages_found: number
  messages_read: number
  messages_written: number
  seconds_left: number | null
  retries_left: number
  can_resume: boolean
  is_upload: boolean
  creation: string
  completed_at: string | null
}

export type CancelAccountImportInput = { name: string }

export type CancelAccountImportOutput = {
  name: string
  account: string
  source: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  provider: 'Gmail' | 'Outlook' | 'iCloud' | 'Yahoo' | 'Other'
  authentication: 'Password' | 'OAuth' | 'Access Token' | 'Service Account'
  email_address: string
  status: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  stage: ('Reading' | 'Copying') | ''
  failure:
    | (
        | 'Provider Refused'
        | 'Address Refused'
        | 'Unreachable'
        | 'File Refused'
        | 'Incomplete'
        | 'Timed Out'
        | 'No Room'
        | 'Unexpected'
      )
    | ''
  results: Array<Result>
  progress: number
  messages_found: number
  messages_read: number
  messages_written: number
  seconds_left: number | null
  retries_left: number
  can_resume: boolean
  is_upload: boolean
  creation: string
  completed_at: string | null
}

export type GetAccountExportsInput = { account: string }

export type GetAccountExportsOutput = { is_available: boolean; rows: Array<AccountExport> }

export type GetAccountExportHistoryInput = {
  status?: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  start?: number
  page_length?: number
}

export type GetAccountExportHistoryOutput = { items: Array<AccountExport>; total: number }

export type StartAccountExportInput = {
  account: string
  contents: Array<'Mail' | 'Calendars' | 'Contacts' | 'Filters'>
}

export type StartAccountExportOutput = {
  name: string
  account: string
  status: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  stage: ('Reading' | 'Packing') | ''
  failure: ('Timed Out' | 'No Room' | 'Unexpected') | ''
  contents: Array<'Mail' | 'Calendars' | 'Contacts' | 'Filters'>
  progress: number
  messages_found: number
  messages_read: number
  messages: number
  events: number
  contacts: number
  filters: number
  items_failed: number
  size: number
  is_downloadable: boolean
  retries_left: number
  creation: string
  completed_at: string | null
  expires_at: string | null
}

export type CancelAccountExportInput = { name: string }

export type CancelAccountExportOutput = {
  name: string
  account: string
  status: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  stage: ('Reading' | 'Packing') | ''
  failure: ('Timed Out' | 'No Room' | 'Unexpected') | ''
  contents: Array<'Mail' | 'Calendars' | 'Contacts' | 'Filters'>
  progress: number
  messages_found: number
  messages_read: number
  messages: number
  events: number
  contacts: number
  filters: number
  items_failed: number
  size: number
  is_downloadable: boolean
  retries_left: number
  creation: string
  completed_at: string | null
  expires_at: string | null
}

export type DownloadAccountExportInput = { name: string }

export type DownloadAccountExportOutput = Blob

export type SaveIdentityInput = {
  account: string
  id: string
  name: string | null
  reply_to: Array<Address>
  bcc: Array<Address>
  html_signature: string | null
  signature: string | null
}

export type SaveIdentityOutput = null

export type SignaturesInput = Record<string, never>

export type SignaturesOutput = Array<Signature>

export type CreateSignatureInput = { signature_name: string; html_body: string | null }

export type CreateSignatureOutput = string

export type UpdateSignatureInput = {
  signature_name: string
  html_body: string | null
  name: string
}

export type UpdateSignatureOutput = null

export type DeleteSignatureInput = { name: string }

export type DeleteSignatureOutput = null

export type InviteInput = { name: string }

export type InviteOutput = {
  name: string
  account: string
  aliases: string | null
  is_admin: 0 | 1
  backup_email: string | null
  invited_by: string | null
  expires_at: string | null
  quota_gb: number | null
  combined_cap_bytes: number | null
  send_invite: 0 | 1
  disable_receiving: 0 | 1
  is_verified: 0 | 1
  groups: string | null
  mailing_lists: string | null
}

export type UpdateInviteInput = {
  name: string
  expires_at: string | null
  combined_cap_bytes: number | null
  account?: string
  is_admin?: boolean
}

export type UpdateInviteOutput = null

export type SendInviteInput = { name: string }

export type SendInviteOutput = null

export type ContactInput = { account: string; id: string }

export type ContactOutput = {
  id: string
  full_name: string | null
  kind: string | null
  emails: Array<Email>
  name: string
  account: string
  uid: string | null
  name_breakup: string
  address_books: Array<BookMembership>
  phones: Array<Phone>
  addresses: Array<PostalAddress>
  created_at: string | null
  updated_at: string | null
  creation: string
  modified: string
}

export type UpdateContactInput = { account: string; id: string; changes: CardChanges }

export type UpdateContactOutput = null

export type BookInput = { account: string; id: string }

export type BookOutput = {
  name: string
  account: string
  id: string
  _name: string
  sort_order: number
  description: string | null
  default: 0 | 1
  subscribed: 0 | 1
  may_read: 0 | 1
  may_write: 0 | 1
  may_admin: 0 | 1
  may_delete: 0 | 1
  creation: string
  modified: string
}

export type UpdateBookInput = { account: string; id: string; changes: BookChanges }

export type UpdateBookOutput = null

export type NotificationPictureInput = { token: string }

export type NotificationPictureOutput = Blob

export type GetUserInfoInput = Record<string, never>

export type GetUserInfoOutput = UserInfo | null

export type GetAllInboxUnreadCountInput = Record<string, never>

export type GetAllInboxUnreadCountOutput = number

export type GetUnifiedFoldersInput = Record<string, never>

export type GetUnifiedFoldersOutput = Array<UnifiedFolder>

export type GetMailboxesInput = { account: string }

export type GetMailboxesOutput = Array<Mailbox>

export type GetIdentitiesInput = { account: string }

export type GetIdentitiesOutput = Array<Identity>

export type GetParticipantIdentitiesInput = { account: string }

export type GetParticipantIdentitiesOutput = Array<ParticipantIdentity>

export type GetAddressBooksInput = { account: string }

export type GetAddressBooksOutput = Array<AddressBook>

export type GetScreenedAddressesInput = { account: string }

export type GetScreenedAddressesOutput = Array<ScreenedAddress>

export type GetGlobalScreenedAddressesInput = Record<string, never>

export type GetGlobalScreenedAddressesOutput = Array<ScreenedAddress>

export type GetSieveScriptsInput = { account: string }

export type GetSieveScriptsOutput = Array<SieveScript>

export type GetDomainsInput = {
  start?: number
  page_length?: number
  txt?: string | null
  status?: ('Active' | 'Pending Verification' | 'Disabled') | null
}

export type GetDomainsOutput = { items: Array<DomainRow>; total: number }

export type GetMembersInput = {
  start?: number
  page_length?: number
  search?: string | null
  is_admin?: boolean | null
  is_enabled?: boolean | null
}

export type GetMembersOutput = { items: Array<MemberRow>; total: number }

export type GetAccountRequestsInput = {
  start?: number
  page_length?: number
  search?: string | null
  status?: 'All' | 'Pending' | 'Accepted' | 'Expired' | 'Setup failed'
}

export type GetAccountRequestsOutput = { items: Array<InviteRow>; total: number }

export type GetGroupsInput = { start?: number; page_length?: number; search?: string | null }

export type GetGroupsOutput = { items: Array<GroupRow>; total: number }

export type GetMailingListsInput = { start?: number; page_length?: number; search?: string | null }

export type GetMailingListsOutput = { items: Array<MailingListRow>; total: number }

export type GetMailingListRecipientsInput = {
  start?: number
  page_length?: number
  search?: string | null
  list_id: string
}

export type GetMailingListRecipientsOutput = { items: Array<RecipientRow>; total: number }

export type GetDmarcReportsInput = {
  start?: number
  page_length?: number
  txt?: string | null
  domain_id?: string | null
  days?: number
}

export type GetDmarcReportsOutput = { items: Array<DmarcRow>; total: number }

export type GetTlsReportsInput = {
  start?: number
  page_length?: number
  txt?: string | null
  domain_id?: string | null
  days?: number
}

export type GetTlsReportsOutput = { items: Array<TlsRow>; total: number }

export type ScreenEmailAddressesInput = {
  account: string
  emails: Array<string>
  action?: 'Spam' | 'Accepted'
  override?: boolean
}

export type ScreenEmailAddressesOutput = null

export type AttachDriveFilesInput = { nodes: Array<string> }

export type AttachDriveFilesOutput = Array<AttachedFile>

export type SyncChangesInput = Record<string, never>

export type SyncChangesOutput = { new_mail_in: Array<string>; changed: boolean; failed: boolean }

export type UnscreenEmailAddressesInput = { account: string; emails: Array<string> }

export type UnscreenEmailAddressesOutput = null

export type GetCalendarClientConfigInput = Record<string, never>

export type GetCalendarClientConfigOutput = {
  server_url?: string
  calendar_url?: string
  username?: string
}

export type GetRecentThreadsFromInput = { account: string; email: string; limit?: number }

export type GetRecentThreadsFromOutput = Array<RecentThread>

export type GetEmailSuggestionsInput = { account: string; text: string; limit?: number }

export type GetEmailSuggestionsOutput = Array<EmailSuggestion>

export type AddParticipantIdentityInput = {
  account: string
  name: string
  email: string
  default?: boolean
}

export type AddParticipantIdentityOutput = string

export type UpdateParticipantIdentityInput = {
  account: string
  name: string
  email: string
  default?: boolean
  id: string
}

export type UpdateParticipantIdentityOutput = null

export type DeleteParticipantIdentitiesInput = { names: Array<string> }

export type DeleteParticipantIdentitiesOutput = null

export type GetBrandingInput = Record<string, never>

export type GetBrandingOutput = {
  brand_name: string | null
  brand_html: string | null
  favicon: string | null
}

export type GetSignupSettingsInput = Record<string, never>

export type GetSignupSettingsOutput = { allow_signup: 0 | 1; has_mail_directory: boolean }

export type GetSignupDomainsInput = Record<string, never>

export type GetSignupDomainsOutput = Array<string>

export type ValidateEmailAssignedInput = { email: string }

export type ValidateEmailAssignedOutput = null

export type SignupInput = { username: string; domain: string; email: string }

export type SignupOutput = string

export type ResendOtpInput = { account_request: string }

export type ResendOtpOutput = null

export type VerifyOtpInput = { account_request: string; otp: string }

export type VerifyOtpOutput = string

export type SendResetPasswordLinkInput = { user: string }

export type SendResetPasswordLinkOutput = null

export type GetUserForResetPasswordKeyInput = { key: string }

export type GetUserForResetPasswordKeyOutput = string | null

export type FetchAttachmentInput = { account: string; blob_id: string }

export type FetchAttachmentOutput = Blob

export type FetchAttachmentsAsZipInput = { account: string; attachments: Array<ZipAttachment> }

export type FetchAttachmentsAsZipOutput = Blob

export type GetMailClientConfigInput = Record<string, never>

export type GetMailClientConfigOutput = Array<MailClientConfig>

export type GetQuotaInput = { account: string }

export type GetQuotaOutput = { disk_quota: number; used_quota: number; used_percentage: number }

export type SetSignatureInput = { identity: string; signature: string }

export type SetSignatureOutput = null

export type CreateMailboxInput = {
  account: string
  name: string
  parent?: string | null
  icon?: string | null
  color?: string | null
  disable_push_notification?: boolean
  automation_rules?: AutomationRulesInput | null
}

export type CreateMailboxOutput = string

export type UpdateMailboxInput = {
  account: string
  name: string
  parent?: string | null
  icon?: string | null
  color?: string | null
  disable_push_notification?: boolean
  automation_rules?: AutomationRulesInput | null
  id: string
  old_name: string
  role?: string | null
}

export type UpdateMailboxOutput = null

export type DeleteMailboxInput = { account: string; id: string; name: string }

export type DeleteMailboxOutput = null

export type ScreenEmailAddressInput = {
  account: string
  email: string
  action?: 'Spam' | 'Accepted'
}

export type ScreenEmailAddressOutput = null

export type CreateSieveScriptInput = {
  account: string
  _name: string
  content: string
  active: boolean
}

export type CreateSieveScriptOutput = null

export type UpdateSieveScriptInput = {
  account: string
  _name: string
  content: string
  active: boolean
  id: string
}

export type UpdateSieveScriptOutput = null

export type DeleteSieveScriptInput = { account: string; id: string }

export type DeleteSieveScriptOutput = null

export type CreateAutomationScriptInput = { account: string; active?: boolean }

export type CreateAutomationScriptOutput = null

export type RebuildAutomationScriptForAccountInput = { account: string }

export type RebuildAutomationScriptForAccountOutput = null

export type GetVacationResponseInput = { account: string }

export type GetVacationResponseOutput = {
  account: string
  enabled: boolean | (0 | 1)
  from_date: string | null
  to_date: string | null
  subject: string | null
  text_body: string | null
  html_body: string | null
  creation: string | null
  modified: string | null
}

export type UpdateVacationResponseInput = {
  account: string
  enabled: boolean | (0 | 1)
  from_date?: string | null
  to_date?: string | null
  subject?: string | null
  text_body?: string | null
  html_body?: string | null
}

export type UpdateVacationResponseOutput = null

export type AddDomainInput = { name: string; description?: string | null }

export type AddDomainOutput = string

export type AddGroupInput = {
  name: string
  domain: string
  description?: string | null
  members?: Array<string> | null
  quota_gb?: number | null
  disable_receiving?: boolean
}

export type AddGroupOutput = string

export type AddGroupEmailInput = { group_id: string; email: string; description?: string | null }

export type AddGroupEmailOutput = null

export type AddGroupMembersInput = { group_id: string; account_ids: Array<string> }

export type AddGroupMembersOutput = null

export type AddMailingListInput = {
  name: string
  domain: string
  recipients?: Array<string> | null
  description?: string | null
}

export type AddMailingListOutput = string

export type AddMailingListEmailInput = {
  list_id: string
  email: string
  description?: string | null
}

export type AddMailingListEmailOutput = null

export type AddMailingListRecipientsInput = { list_id: string; recipients: Array<string> }

export type AddMailingListRecipientsOutput = null

export type AddMemberInput = {
  username: string
  domain: string
  is_admin: boolean
  send_invite: boolean
  backup_email: string
  first_name?: string | null
  last_name?: string | null
  password?: string | null
  expires_at?: string | null
  aliases?: Array<string> | null
  groups?: Array<string> | null
  mailing_lists?: Array<string> | null
  quota_gb?: number | null
  locale?: string | null
  time_zone?: string | null
  disable_receiving?: boolean
}

export type AddMemberOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type AddMemberEmailInput = { member_id: string; email: string; description?: string | null }

export type AddMemberEmailOutput = null

export type AddMemberToGroupsInput = { member_id: string; group_ids: Array<string> }

export type AddMemberToGroupsOutput = null

export type AddMemberToMailingListsInput = { member_id: string; list_ids: Array<string> }

export type AddMemberToMailingListsOutput = null

export type ChangeMemberPasswordInput = { member_id: string; new_password: string }

export type ChangeMemberPasswordOutput = null

export type ConvertGroupToMemberInput = {
  group_id: string
  first_name: string
  last_name?: string | null
}

export type ConvertGroupToMemberOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type ConvertMemberToGroupInput = { member_id: string; confirmation: string }

export type ConvertMemberToGroupOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type DeleteAccountRequestsInput = { names: Array<string> }

export type DeleteAccountRequestsOutput = null

export type RemoveFailedCreationInput = { name: string }

export type RemoveFailedCreationOutput = null

export type RetryAccountCreationInput = { name: string }

export type RetryAccountCreationOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type DeleteDomainInput = { domain_id: string }

export type DeleteDomainOutput = null

export type DeleteGroupsInput = { ids: Array<string> }

export type DeleteGroupsOutput = null

export type DeleteMailingListsInput = { ids: Array<string> }

export type DeleteMailingListsOutput = null

export type DeleteMembersInput = { names: Array<string>; confirmation?: string }

export type DeleteMembersOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type DisableMembersInput = { names: Array<string> }

export type DisableMembersOutput = Array<MemberOutcome>

export type EnableMembersInput = { names: Array<string> }

export type EnableMembersOutput = Array<MemberOutcome>

export type GetAccountOptionsInput = Record<string, never>

export type GetAccountOptionsOutput = { locales: Array<Option>; time_zones: Array<Option> }

export type GetAccountsInput = { search?: string | null; limit?: number }

export type GetAccountsOutput = Array<AddressRef>

export type GetDomainInput = { domain_id: string }

export type GetDomainOutput = {
  id: string
  name: string
  description: string
  status: 'Active' | 'Pending Verification' | 'Disabled'
  is_enabled: boolean
  catch_all_address: string
  sub_addressing: boolean
  allow_relaying: boolean
  is_verified: boolean
  is_hosted: boolean
  last_verified_at: string | null
  created_at: string | null
  dns_record_groups: Array<DnsGroup>
  dns_records: Array<DnsRecord>
}

export type GetDomainDnsCsvInput = { domain_id: string }

export type GetDomainDnsCsvOutput = string

export type GetDomainDnsJsonInput = { domain_id: string }

export type GetDomainDnsJsonOutput = string

export type GetDomainDnsZoneInput = { domain_id: string }

export type GetDomainDnsZoneOutput = string

export type GetDomainOwnershipRecordInput = { name: string }

export type GetDomainOwnershipRecordOutput = { domain: string; ownership_record: OwnershipRecord }

export type GetEnabledDomainsInput = Record<string, never>

export type GetEnabledDomainsOutput = Array<string>

export type GetGroupInput = { group_id: string }

export type GetGroupOutput = {
  id: string
  name: string
  email: string
  description: string | null
  disable_receiving: boolean
  quota_gb: number
  used_bytes: number | null
  created_at: string | null
  email_addresses: Array<AccountAddress>
  members: Array<GroupMember>
  quota: Quota
}

export type GetMailingListInput = {
  list_id: string
  start?: number
  limit?: number
  search?: string | null
}

export type GetMailingListOutput = {
  id: string
  name: string
  email: string
  description: string | null
  recipient_count: number
  email_addresses: Array<AccountAddress>
  recipients: Array<string>
  recipient_rows: Array<RecipientRow>
  recipient_total: number
}

export type GetMemberInput = { member_id: string }

export type GetMemberOutput = {
  name: string
  email: string
  full_name: string
  user_image: string | null
  description: string
  last_active: string | null
  joined_on: string | null
  enabled: boolean
  is_admin: boolean
  account: string | null
  email_addresses: Array<AccountAddress>
  groups: Array<AddressRef>
  mailing_lists: Array<AddressRef>
  quota: Quota
  locale: string | null
  time_zone: string | null
  disable_receiving: boolean
}

export type RemoveGroupEmailInput = { group_id: string; email: string }

export type RemoveGroupEmailOutput = null

export type RemoveGroupMemberInput = { group_id: string; account_id: string }

export type RemoveGroupMemberOutput = null

export type RemoveMailingListEmailInput = { list_id: string; email: string }

export type RemoveMailingListEmailOutput = null

export type RemoveMailingListRecipientInput = { list_id: string; email: string }

export type RemoveMailingListRecipientOutput = null

export type RemoveMemberEmailInput = { member_id: string; email: string }

export type RemoveMemberEmailOutput = null

export type RemoveMemberFromGroupInput = { member_id: string; group_id: string }

export type RemoveMemberFromGroupOutput = null

export type RemoveMemberFromMailingListInput = { member_id: string; list_id: string }

export type RemoveMemberFromMailingListOutput = null

export type SetDomainEnabledInput = { domain_id: string; enabled: boolean }

export type SetDomainEnabledOutput = {
  id: string
  name: string
  description: string
  status: 'Active' | 'Pending Verification' | 'Disabled'
  is_enabled: boolean
  catch_all_address: string
  sub_addressing: boolean
  allow_relaying: boolean
  is_verified: boolean
  is_hosted: boolean
  last_verified_at: string | null
  created_at: string | null
}

export type SetGroupEmailEnabledInput = { group_id: string; email: string; enabled: number }

export type SetGroupEmailEnabledOutput = null

export type SetGroupReceivingEnabledInput = { group_id: string; enabled: boolean }

export type SetGroupReceivingEnabledOutput = null

export type SetMailingListEmailEnabledInput = { list_id: string; email: string; enabled: number }

export type SetMailingListEmailEnabledOutput = null

export type SetMemberEmailEnabledInput = { member_id: string; email: string; enabled: number }

export type SetMemberEmailEnabledOutput = null

export type SetMemberReceivingEnabledInput = { member_id: string; enabled: boolean }

export type SetMemberReceivingEnabledOutput = null

export type UpdateDomainInput = {
  domain_id: string
  description?: string | null
  catch_all_address?: string | null
  sub_addressing?: boolean | null
  allow_relaying?: boolean | null
}

export type UpdateDomainOutput = DomainRow | Domain

export type UpdateGroupInput = {
  group_id: string
  description?: string | null
  quota_gb?: number | null
}

export type UpdateGroupOutput = null

export type UpdateMailingListInput = { list_id: string; description?: string | null }

export type UpdateMailingListOutput = null

export type UpdateMemberInput = {
  member_id: string
  role?: string | null
  description?: string | null
  quota_gb?: number | null
  locale?: string | null
  time_zone?: string | null
}

export type UpdateMemberOutput = null

export type VerifyDomainInput = { domain_id: string }

export type VerifyDomainOutput = { is_verified: boolean }

export type GetOwnCredentialsInput = { kind: 'app_password' | 'api_key' }

export type GetOwnCredentialsOutput = Array<Credential>

export type CreateOwnCredentialInput = {
  kind: 'app_password' | 'api_key'
  description: string
  expires_at?: string | null
}

export type CreateOwnCredentialOutput = {
  id: string
  description: string
  created_at: string | null
  expires_at: string | null
  is_suite_login: boolean
  secret: string
}

export type RevokeOwnCredentialInput = { kind: 'app_password' | 'api_key'; id: string }

export type RevokeOwnCredentialOutput = null

export type GetMemberCredentialsInput = { kind: 'app_password' | 'api_key'; member_id: string }

export type GetMemberCredentialsOutput = Array<Credential>

export type CreateMemberCredentialInput = {
  kind: 'app_password' | 'api_key'
  description: string
  expires_at?: string | null
  member_id: string
}

export type CreateMemberCredentialOutput = {
  id: string
  description: string
  created_at: string | null
  expires_at: string | null
  is_suite_login: boolean
  secret: string
}

export type RevokeMemberCredentialInput = {
  kind: 'app_password' | 'api_key'
  id: string
  member_id: string
}

export type RevokeMemberCredentialOutput = null

export type RenewMemberSuiteLoginInput = { member_id: string }

export type RenewMemberSuiteLoginOutput = null

export type AddIdentityInput = {
  account: string
  email: string
  name?: string | null
  reply_to?: Array<Address> | null
  bcc?: Array<Address> | null
  text_signature?: string | null
  html_signature?: string | null
}

export type AddIdentityOutput = string

export type DeleteIdentityNamesInput = { names: Array<string> }

export type DeleteIdentityNamesOutput = null

export type GetDmarcReportInput = { report_id: string }

export type GetDmarcReportOutput = {
  id: string
  domain: string | null
  reporter: string | null
  reporter_email: string | null
  report_id: string | null
  subject: string | null
  to: Array<string>
  date_range_begin: string | null
  date_range_end: string | null
  received_at: string | null
  reports: number
  version: number | null
  policy: DmarcPolicy
  errors: string | null
  pass_rate: number | null
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  records: Array<DmarcRecord>
}

export type GetDmarcSummaryInput = { domain_id?: string | null; days?: number }

export type GetDmarcSummaryOutput = {
  since: string | null
  until: string | null
  totals: DmarcTotals
  domains: Array<DmarcDomain>
  sources: Array<DmarcSource>
  reporters: Array<DmarcReporter>
}

export type GetTlsReportInput = { report_id: string }

export type GetTlsReportOutput = {
  id: string
  domain: string | null
  reporter: string | null
  reporter_email: string | null
  report_id: string | null
  subject: string | null
  to: Array<string>
  date_range_begin: string | null
  date_range_end: string | null
  received_at: string | null
  reports: number
  contact_info: string | null
  policy_types: Array<string>
  successful: number
  failed: number
  sessions: number
  success_rate: number | null
  policies: Array<TlsPolicy>
  failures: Array<TlsFailure>
}

export type GetTlsSummaryInput = { domain_id?: string | null; days?: number }

export type GetTlsSummaryOutput = {
  since: string | null
  until: string | null
  totals: TlsTotals
  domains: Array<TlsDomain>
  reporters: Array<TlsReporter>
  failures: Array<FailureType>
}

export type GetOverviewInput = Record<string, never>

export type GetOverviewOutput = {
  members: MemberCount | null
  pending_invites: number | null
  domains: number | null
  groups: number | null
  mailing_lists: number | null
  limits: Limits | null
  storage?: Storage
  site?: Site
  domains_needing_attention?: Array<AttentionDomain>
  invites?: InviteCount
  recent_accounts?: Array<RecentAccount>
  disabled_accounts?: Array<DisabledAccount>
  workspace?: Workspace
}

export type GetContactCardsInput = {
  account: string
  filter?: ContactFilter | null
  limit?: number
  start?: number
}

export type GetContactCardsOutput = { rows: Array<ContactSummary>; total: number }

export type GetContactsInput = {
  account: string
  filter?: ContactFilter | null
  limit?: number
  start?: number
}

export type GetContactsOutput = Array<RecipientContact>

export type GetAddressBookContactCountInput = { account: string; address_book: string }

export type GetAddressBookContactCountOutput = number

export type AddContactCardInput = {
  account: string
  address_book_ids: Array<string>
  full_name?: string | null
  kind?: string | null
  emails?: Array<Email> | null
  phones?: Array<Phone> | null
  addresses?: Array<PostalAddress> | null
}

export type AddContactCardOutput = string

export type DeleteContactCardsInput = { account: string; ids: Array<string> }

export type DeleteContactCardsOutput = null

export type ContactCardAddToAddressBookInput = {
  account: string
  ids: Array<string>
  address_book_id: string
}

export type ContactCardAddToAddressBookOutput = null

export type ContactCardRemoveFromAddressBookInput = {
  account: string
  ids: Array<string>
  address_book_id: string
}

export type ContactCardRemoveFromAddressBookOutput = null

export type AddAddressBookInput = {
  account: string
  name: string
  description?: string | null
  sort_order?: number
  default?: boolean
  subscribed?: boolean
}

export type AddAddressBookOutput = string

export type DeleteAddressBooksInput = { account: string; ids: Array<string> }

export type DeleteAddressBooksOutput = null

export type GetThreadsInput = {
  account: string
  limit: number
  start?: number
  cursor?: string
  filter_by?: string | null
  category?: string | null
  mailbox: string
}

export type GetThreadsOutput = {
  rows: Array<Thread>
  mailbox: string
  has_more: boolean
  next_cursor: string | null
  query_state: string | null
}

export type GetUnifiedThreadsInput = {
  limit: number
  start?: number
  cursor?: string
  filter_by?: string | null
  category?: string | null
  folder: string
}

export type GetUnifiedThreadsOutput = {
  rows: Array<Thread>
  has_more: boolean
  next_cursor: string | null
  unavailable_accounts?: Array<string>
}

export type GetTabCountsInput = { account: string; mailbox: string }

export type GetTabCountsOutput = Array<TabCount>

export type GetUnifiedTabCountsInput = { folder: string }

export type GetUnifiedTabCountsOutput = Array<TabCount>

export type ClearListInput = {
  action: 'read' | 'archive' | 'trash'
  account?: string | null
  mailbox?: string | null
  folder?: string | null
  category?: string | null
  filter_by?: string | null
}

export type ClearListOutput = { cleared: Array<ClearedMail>; failed: Array<string> }

export type OpenConversationInput = {
  account: string
  thread_id: string
  view?: string | null
  match?: string | null
  contents?: boolean
}

export type OpenConversationOutput = {
  thread_id: string
  subject: string | null
  acting?: Acting | null
  index: Array<IndexEntry>
  first_time?: Array<string>
  messages: Array<MessageContent>
}

export type ReadMessagesInput = { account: string; ids: Array<string>; full?: boolean }

export type ReadMessagesOutput = Array<MessageContent>

export type SearchMailsInput = {
  account: string
  filter?: SearchFilter | null
  limit?: number
  start?: number
  all_accounts?: boolean
  junk_and_trash?: boolean
}

export type SearchMailsOutput = { rows: Array<SearchRow>; total: number }

export type CountJunkAndTrashMatchesInput = {
  account: string
  filter?: SearchFilter | null
  all_accounts?: boolean
}

export type CountJunkAndTrashMatchesOutput = { count: number; junk: boolean; trash: boolean }

export type GetMimeMessageInput = { name: string }

export type GetMimeMessageOutput = {
  message: string
  message_id: MimeField
  created_at: MimeField
  subject: MimeField
  from: MimeField
  to: MimeField
  cc: MimeField
  bcc: MimeField
  spf?: MimeField
  dkim?: MimeField
  dmarc?: MimeField
}

export type GetUnsubscribeOptionsInput = { account: string; ids: Array<string> }

export type GetUnsubscribeOptionsOutput = { [key: string]: UnsubscribeOption }

export type GetFirstTimeSenderMailInput = { account: string; ids: Array<string> }

export type GetFirstTimeSenderMailOutput = Array<string>

export type UnsubscribeMailInput = { account: string; id: string }

export type UnsubscribeMailOutput = 'one_click' | 'mailto' | 'already'

export type GetDeliveryStatusInput = { account: string; id: string }

export type GetDeliveryStatusOutput = {
  reporting_mta: string
  arrival_date: string
  original_envelope_id: string
  recipients: Array<DeliveryRecipient>
  sent_thread_id: string | null
  submission_id: string | null
}

export type CreateMailInput = {
  account: string
  from_email: string
  to: Array<RecipientInput>
  cc: Array<RecipientInput>
  bcc: Array<RecipientInput>
  subject: string | null
  html_body: string | null
  from_name?: string
  attachments?: Array<DraftAttachment> | null
  send_at?: string | null
  undo_send?: boolean
  remind_at?: string | null
  draft_key?: string | null
  in_reply_to?: string | null
  in_reply_to_id?: string | null
  forwarded_from_id?: string | null
  save_as_draft?: boolean
}

export type CreateMailOutput = {
  name: string
  id: string | null
  status: string
  error: string | null
  thread_id: string | null
  submission_id: string | null
  refused_recipients: Array<RefusedRecipient>
  send_at: string | null
  undo_send_period: number | null
  sent_other_words?: boolean
}

export type ReactInput = { account: string; id: string; emoji: string }

export type ReactOutput = { id: string | null; thread_id: string | null }

export type UpdateDraftMailInput = {
  account: string
  from_email: string
  to: Array<RecipientInput>
  cc: Array<RecipientInput>
  bcc: Array<RecipientInput>
  subject: string | null
  html_body: string | null
  from_name?: string
  attachments?: Array<DraftAttachment> | null
  send_at?: string | null
  undo_send?: boolean
  remind_at?: string | null
  draft_key?: string | null
  id: string
  submit?: boolean
}

export type UpdateDraftMailOutput = {
  name: string
  id: string | null
  status: string
  error: string | null
  thread_id: string | null
  submission_id: string | null
  refused_recipients: Array<RefusedRecipient>
  send_at: string | null
  undo_send_period: number | null
  sent_other_words?: boolean
}

export type DeleteMailInput = { account: string; id: string }

export type DeleteMailOutput = null

export type ActOnConversationsInput = {
  account: string
  view: string
  thread_ids: Array<string>
  action:
    | 'read'
    | 'unread'
    | 'star'
    | 'unstar'
    | 'pin'
    | 'unpin'
    | 'archive'
    | 'unarchive'
    | 'move'
    | 'junk'
    | 'not_junk'
    | 'trash'
    | 'snooze'
    | 'unsnooze'
    | 'add_to_folder'
    | 'remove_from_folder'
    | 'delete'
    | 'discard'
  mailbox?: string | null
  ids?: Array<string>
  screen_action?: ('Spam' | 'Accepted') | null
  leaves?: string | null
  until?: string | null
}

export type ActOnConversationsOutput = {
  ids: Array<string>
  undo: string | null
  left_inbox: boolean
  running: boolean
}

export type UndoConversationActionInput = { token: string }

export type UndoConversationActionOutput = Array<string>

export type GetConversationActionProgressInput = { token: string }

export type GetConversationActionProgressOutput = {
  state: 'running' | 'done' | 'failed' | 'undoing' | 'undone'
  done: number
  total: number
  left_inbox: boolean
}

export type SetFlaggedInput = { account: string; ids: Array<string>; flagged: boolean }

export type SetFlaggedOutput = { ids: Array<string>; flagged: boolean }

export type PinMailsInput = {
  account: string
  ids: Array<string>
  pinned: boolean
  mailbox?: string | null
}

export type PinMailsOutput = { ids: Array<string>; pinned: boolean }

export type SnoozeMailsInput = {
  account: string
  ids: Array<string>
  until: string
  leaves?: string | null
}

export type SnoozeMailsOutput = { updated: Array<string>; left_inbox: boolean }

export type UnsnoozeMailsInput = { account: string; ids: Array<string>; leaves?: string | null }

export type UnsnoozeMailsOutput = {
  updated: Array<string>
  left_inbox: boolean
  waited: Array<Waited>
}

export type RemindIfNoReplyInput = { account: string; ids: Array<string>; remind_at: string }

export type RemindIfNoReplyOutput = { remind_at: string | null }

export type CancelReplyReminderInput = { account: string; thread_id: string }

export type CancelReplyReminderOutput = null

export type GetReplyReminderInput = { account: string; thread_id: string }

export type GetReplyReminderOutput = { remind_at: string | null }

export type DismissReturnedMailInput = { account: string; thread_ids: Array<string> }

export type DismissReturnedMailOutput = { ids: Array<string>; no_reply_ids: Array<string> }

export type RestoreReturnedMailInput = {
  account: string
  ids: Array<string>
  no_reply_ids: Array<string>
}

export type RestoreReturnedMailOutput = null

export type SetMailsSeenInput = { account: string; ids: Array<string>; seen: boolean }

export type SetMailsSeenOutput = Array<string>

export type GetReadThreadsInput = { threads: Array<ThreadRef> }

export type GetReadThreadsOutput = Array<ThreadRef>

export type MoveMailsInput = {
  account: string
  ids: Array<string>
  mailbox: string
  clear_junk?: boolean
}

export type MoveMailsOutput = null

export type FileMailsInput = {
  account: string
  ids: Array<string>
  action: 'archive' | 'unarchive' | 'move' | 'junk' | 'not_junk' | 'trash'
  mailbox?: string | null
  screen_action?: string | null
  leaves?: string | null
  shows?: { [key: string]: Array<ShownFolder> } | null
}

export type FileMailsOutput = { updated: Array<string>; left_inbox: boolean }

export type AddMailsToMailboxInput = { account: string; ids: Array<string>; mailbox_id: string }

export type AddMailsToMailboxOutput = null

export type RemoveMailsFromMailboxInput = {
  account: string
  ids: Array<string>
  mailbox_id: string
}

export type RemoveMailsFromMailboxOutput = null

export type SetMailsMailboxesInput = {
  account: string
  mails: Array<Membership>
  screen_action?: string | null
}

export type SetMailsMailboxesOutput = null

export type SetMailsSpamStatusInput = {
  account: string
  ids: Array<string>
  spam: boolean
  screen_action?: string | null
}

export type SetMailsSpamStatusOutput = Array<string>

export type EmptyUserMailboxInput = { account: string; mailbox: string }

export type EmptyUserMailboxOutput = null

export type AllowScreeningSendersInput = {
  account: string
  from_emails: Array<string>
  destination?: 'inbox' | 'archive' | 'trash'
}

export type AllowScreeningSendersOutput = { [key: string]: Array<string> }

export type ScreenOutSendersInput = { account: string; from_emails: Array<string> }

export type ScreenOutSendersOutput = { [key: string]: Array<string> }

export type UndoScreeningVerdictInput = {
  account: string
  from_emails: Array<string>
  ids: Array<string>
}

export type UndoScreeningVerdictOutput = null

export type BlockSendersInput = { account: string; from_emails: Array<string>; ids?: Array<string> }

export type BlockSendersOutput = { inbox: number }

export type JunkSendersInboxMailInput = { account: string; from_emails: Array<string> }

export type JunkSendersInboxMailOutput = Array<string>

export type GetSubmissionsInput = {
  account: string
  undo_status?: string | null
  identity_id?: string | null
  email_id?: string | null
  thread_id?: string | null
  before?: string | null
  after?: string | null
  waiting_only?: boolean
  start?: number
  page_length?: number
}

export type GetSubmissionsOutput = { rows: Array<Submission>; total: number }

export type GetScheduledMailInput = { account: string; id: string }

export type GetScheduledMailOutput = {
  id: string
  email_id: string | null
  thread_id: string | null
  send_at: string | null
  undo_status: ('pending' | 'final' | 'canceled') | null
  status:
    | 'failed'
    | 'retrying'
    | 'queued'
    | 'scheduled'
    | 'cancelled'
    | 'sent'
    | 'delivered'
    | 'displayed'
  retries: number | null
  recipients_status: Array<RecipientState>
  delivery_errors: Array<DeliveryError>
  subject: string | null
  from_name: string | null
  from_email: string | null
  recipients: Array<Recipient>
  email_deleted: boolean
  identity_email: string | null
  envelope_from: string | null
  envelope_recipients: Array<string | null>
  priority: number
  next_retry: string | null
  dsn_count: number
  dsn_thread_id: string | null
  mdn_count: number
}

export type RescheduleMailInput = { account: string; id: string; send_at: string }

export type RescheduleMailOutput = { id: string | null; send_at: string }

export type SendScheduledMailNowInput = { account: string; id: string }

export type SendScheduledMailNowOutput = { id: string | null; thread_id: string | null }

export type CancelScheduledMailInput = { account: string; id: string }

export type CancelScheduledMailOutput = { id: string | null }

export type RetryFailedMailInput = { account: string; id: string }

export type RetryFailedMailOutput = { id: string | null }

export type DismissFailedMailInput = { account: string; id: string }

export type DismissFailedMailOutput = null

export type DeleteMessagesInput = { names: Array<string> }

export type DeleteMessagesOutput = null

export type FetchMailAsEmlInput = { name: string }

export type FetchMailAsEmlOutput = Blob

export type FetchPushSubscriptionsInput = { user: string; page?: number; limit?: number }

export type FetchPushSubscriptionsOutput = Array<Subscription>

export type AddPushSubscriptionInput = {
  user: string
  device_client_id?: string | null
  url?: string | null
  types?: Array<string> | null
}

export type AddPushSubscriptionOutput = string

export type RenewPushSubscriptionInput = { user: string; id: string }

export type RenewPushSubscriptionOutput = null

export type DeletePushSubscriptionsInput = { names: Array<string> }

export type DeletePushSubscriptionsOutput = null

export const api = {
  inbox: {
    summary: query<InboxSummaryInput, InboxSummaryOutput>(
      'inbox_summary',
      'inbox.summary',
      'GET',
      'inbox-summary',
    ),
    unreadCount: query<
      GetAllInboxUnreadCountInput,
      GetAllInboxUnreadCountOutput,
      'PermissionError' | 'AuthenticationError'
    >(
      'get_all_inbox_unread_count',
      'inbox.unreadCount',
      'POST',
      '/api/method/suite.mail.api.mail.get_all_inbox_unread_count',
      { envelope: 'message' },
    ),
  },
  public: {
    accountRequest: query<
      GetAccountRequestInput,
      GetAccountRequestOutput,
      'RateLimitExceededError'
    >('get_account_request', 'public.accountRequest', 'GET', 'invitations/{request_key}'),
    accountOptions: query<
      GetAccountSetupOptionsInput,
      GetAccountSetupOptionsOutput,
      'InvitationClosed' | 'RateLimitExceededError'
    >(
      'get_account_setup_options',
      'public.accountOptions',
      'GET',
      'invitations/{request_key}/options',
    ),
    createAccount: mutation<
      CreateAccountInput,
      CreateAccountOutput,
      | 'DoesNotExistError'
      | 'InvitationClosed'
      | 'WeakPassword'
      | 'DriveSetupFailed'
      | 'MailboxSetupFailed'
      | 'AccountActivationFailed'
      | 'RateLimitExceededError'
    >('create_account', 'public.createAccount', 'POST', 'invitations/{request_key}/account', {
      empty: true,
    }),
    branding: query<
      GetBrandingInput,
      GetBrandingOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >('get_branding', 'public.branding', 'POST', '/api/method/suite.mail.api.get_branding', {
      envelope: 'message',
    }),
    signupSettings: query<
      GetSignupSettingsInput,
      GetSignupSettingsOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >(
      'get_signup_settings',
      'public.signupSettings',
      'POST',
      '/api/method/suite.mail.api.get_signup_settings',
      { envelope: 'message' },
    ),
    signupDomains: query<
      GetSignupDomainsInput,
      GetSignupDomainsOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >(
      'get_signup_domains',
      'public.signupDomains',
      'POST',
      '/api/method/suite.mail.api.get_signup_domains',
      { envelope: 'message' },
    ),
    checkEmail: query<
      ValidateEmailAssignedInput,
      ValidateEmailAssignedOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >(
      'validate_email_assigned',
      'public.checkEmail',
      'POST',
      '/api/method/suite.mail.api.account.validate_email_assigned',
      { envelope: 'message', empty: true },
    ),
    signup: mutation<
      SignupInput,
      SignupOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >('signup', 'public.signup', 'POST', '/api/method/suite.mail.api.account.signup', {
      envelope: 'message',
    }),
    resendCode: mutation<
      ResendOtpInput,
      ResendOtpOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >('resend_otp', 'public.resendCode', 'POST', '/api/method/suite.mail.api.account.resend_otp', {
      envelope: 'message',
      empty: true,
    }),
    verifyCode: mutation<
      VerifyOtpInput,
      VerifyOtpOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >('verify_otp', 'public.verifyCode', 'POST', '/api/method/suite.mail.api.account.verify_otp', {
      envelope: 'message',
    }),
    sendResetLink: mutation<
      SendResetPasswordLinkInput,
      SendResetPasswordLinkOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >(
      'send_reset_password_link',
      'public.sendResetLink',
      'POST',
      '/api/method/suite.mail.api.account.send_reset_password_link',
      { envelope: 'message', empty: true },
    ),
    resetAccount: query<
      GetUserForResetPasswordKeyInput,
      GetUserForResetPasswordKeyOutput,
      'PermissionError' | 'AuthenticationError' | 'ValidationError'
    >(
      'get_user_for_reset_password_key',
      'public.resetAccount',
      'POST',
      '/api/method/suite.mail.api.account.get_user_for_reset_password_key',
      { envelope: 'message' },
    ),
  },
  settings: {
    regional: query<RegionalPreferencesInput, RegionalPreferencesOutput>(
      'regional_preferences',
      'settings.regional',
      'GET',
      'settings/regional',
    ),
    updateRegional: mutation<UpdateRegionalPreferencesInput, UpdateRegionalPreferencesOutput>(
      'update_regional_preferences',
      'settings.updateRegional',
      'PATCH',
      'settings/regional',
      { empty: true },
    ),
    credentials: query<CredentialsInput, CredentialsOutput>(
      'credentials',
      'settings.credentials',
      'GET',
      'settings/credentials',
    ),
    updateCredentials: mutation<UpdateCredentialsInput, UpdateCredentialsOutput>(
      'update_credentials',
      'settings.updateCredentials',
      'PATCH',
      'settings/credentials',
      { empty: true },
    ),
    updatePreferences: mutation<UpdatePreferencesInput, UpdatePreferencesOutput>(
      'update_preferences',
      'settings.updatePreferences',
      'PATCH',
      'settings/preferences',
      { empty: true },
    ),
    account: query<AccountPreferencesInput, AccountPreferencesOutput>(
      'account_preferences',
      'settings.account',
      'GET',
      'settings/account',
    ),
    updateAccount: mutation<UpdateAccountPreferencesInput, UpdateAccountPreferencesOutput>(
      'update_account_preferences',
      'settings.updateAccount',
      'PATCH',
      'settings/account',
      { empty: true },
    ),
    clientConfig: query<
      GetMailClientConfigInput,
      GetMailClientConfigOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_mail_client_config',
      'settings.clientConfig',
      'POST',
      '/api/method/suite.mail.api.account.get_mail_client_config',
      { envelope: 'message' },
    ),
    quota: query<GetQuotaInput, GetQuotaOutput, 'PermissionError' | 'ValidationError'>(
      'get_quota',
      'settings.quota',
      'POST',
      '/api/method/suite.mail.api.account.get_quota',
      { envelope: 'message' },
    ),
  },
  mailboxes: {
    subscribe: mutation<SubscribeMailboxInput, SubscribeMailboxOutput>(
      'subscribe_mailbox',
      'mailboxes.subscribe',
      'PATCH',
      'settings/mailbox',
      { empty: true },
    ),
    list: query<GetMailboxesInput, GetMailboxesOutput, 'PermissionError' | 'AuthenticationError'>(
      'get_mailboxes',
      'mailboxes.list',
      'POST',
      '/api/method/suite.mail.api.mail.get_mailboxes',
      { envelope: 'message' },
    ),
    create: mutation<
      CreateMailboxInput,
      CreateMailboxOutput,
      'PermissionError' | 'ValidationError'
    >(
      'create_mailbox',
      'mailboxes.create',
      'POST',
      '/api/method/suite.mail.api.mail.create_mailbox',
      { envelope: 'message' },
    ),
    update: mutation<
      UpdateMailboxInput,
      UpdateMailboxOutput,
      'PermissionError' | 'ValidationError'
    >(
      'update_mailbox',
      'mailboxes.update',
      'POST',
      '/api/method/suite.mail.api.mail.update_mailbox',
      { envelope: 'message', empty: true },
    ),
    delete: mutation<
      DeleteMailboxInput,
      DeleteMailboxOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_mailbox',
      'mailboxes.delete',
      'POST',
      '/api/method/suite.mail.api.mail.delete_mailbox',
      { envelope: 'message', empty: true },
    ),
    empty: mutation<
      EmptyUserMailboxInput,
      EmptyUserMailboxOutput,
      'PermissionError' | 'ValidationError'
    >(
      'empty_user_mailbox',
      'mailboxes.empty',
      'POST',
      '/api/method/suite.mail.api.mail.empty_user_mailbox',
      { envelope: 'message', empty: true },
    ),
  },
  accountImports: {
    list: query<GetAccountImportsInput, GetAccountImportsOutput, 'BadRequest'>(
      'get_account_imports',
      'accountImports.list',
      'GET',
      'account-imports',
    ),
    history: page<
      GetAccountImportHistoryInput,
      GetAccountImportHistoryOutput,
      GetAccountImportHistoryOutput['items'][number],
      'BadRequest'
    >(
      { offset: 'start', rows: 'items', total: 'total' },
      'get_account_import_history',
      'accountImports.history',
      'GET',
      'account-imports/history',
    ),
    start: mutation<
      StartAccountImportInput,
      StartAccountImportOutput,
      'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'
    >('start_account_import', 'accountImports.start', 'POST', 'account-imports'),
    signIn: mutation<
      BeginAccountImportSignInInput,
      BeginAccountImportSignInOutput,
      'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'
    >('begin_account_import_sign_in', 'accountImports.signIn', 'POST', 'account-imports/sign-in'),
    uploads: {
      create: mutation<
        OpenAccountImportUploadInput,
        OpenAccountImportUploadOutput,
        'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'
      >(
        'open_account_import_upload',
        'accountImports.uploads.create',
        'POST',
        'account-imports/uploads',
      ),
      chunk: mutation<
        UploadAccountImportChunkInput,
        UploadAccountImportChunkOutput,
        'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'
      >(
        'upload_account_import_chunk',
        'accountImports.uploads.chunk',
        'PUT',
        'account-imports/uploads/{upload_id}/chunk',
        { body: 'chunk' },
      ),
    },
    resume: mutation<
      ResumeAccountImportInput,
      ResumeAccountImportOutput,
      'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'
    >('resume_account_import', 'accountImports.resume', 'POST', 'account-imports/{name}/resume'),
    cancel: mutation<
      CancelAccountImportInput,
      CancelAccountImportOutput,
      'BadRequest' | 'PermissionError' | 'DoesNotExistError'
    >('cancel_account_import', 'accountImports.cancel', 'POST', 'account-imports/{name}/cancel'),
  },
  accountExports: {
    list: query<GetAccountExportsInput, GetAccountExportsOutput, 'BadRequest'>(
      'get_account_exports',
      'accountExports.list',
      'GET',
      'account-exports',
    ),
    history: page<
      GetAccountExportHistoryInput,
      GetAccountExportHistoryOutput,
      GetAccountExportHistoryOutput['items'][number],
      'BadRequest'
    >(
      { offset: 'start', rows: 'items', total: 'total' },
      'get_account_export_history',
      'accountExports.history',
      'GET',
      'account-exports/history',
    ),
    start: mutation<
      StartAccountExportInput,
      StartAccountExportOutput,
      'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'
    >('start_account_export', 'accountExports.start', 'POST', 'account-exports'),
    cancel: mutation<
      CancelAccountExportInput,
      CancelAccountExportOutput,
      'BadRequest' | 'PermissionError' | 'DoesNotExistError'
    >('cancel_account_export', 'accountExports.cancel', 'POST', 'account-exports/{name}/cancel'),
    download: query<
      DownloadAccountExportInput,
      DownloadAccountExportOutput,
      'BadRequest' | 'PermissionError' | 'DoesNotExistError'
    >(
      'download_account_export',
      'accountExports.download',
      'GET',
      'account-exports/{name}/download',
      { bytes: true },
    ),
  },
  identities: {
    save: mutation<SaveIdentityInput, SaveIdentityOutput>(
      'save_identity',
      'identities.save',
      'PATCH',
      'identities',
      { empty: true },
    ),
    list: query<GetIdentitiesInput, GetIdentitiesOutput, 'PermissionError' | 'AuthenticationError'>(
      'get_identities',
      'identities.list',
      'POST',
      '/api/method/suite.mail.api.account.get_identities',
      { envelope: 'message' },
    ),
    setSignature: mutation<
      SetSignatureInput,
      SetSignatureOutput,
      'PermissionError' | 'ValidationError'
    >(
      'set_signature',
      'identities.setSignature',
      'POST',
      '/api/method/suite.mail.api.account.set_signature',
      { envelope: 'message', empty: true },
    ),
    create: mutation<AddIdentityInput, AddIdentityOutput, 'PermissionError' | 'ValidationError'>(
      'add_identity',
      'identities.create',
      'POST',
      '/api/method/suite.mail.doctype.identity.identity.add_identity',
      { envelope: 'message' },
    ),
    delete: mutation<
      DeleteIdentityNamesInput,
      DeleteIdentityNamesOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_identity_names',
      'identities.delete',
      'POST',
      '/api/method/suite.mail.doctype.identity.identity.bulk_delete',
      { envelope: 'message', empty: true },
    ),
  },
  signatures: {
    list: query<SignaturesInput, SignaturesOutput>(
      'signatures',
      'signatures.list',
      'GET',
      'signatures',
    ),
    create: mutation<CreateSignatureInput, CreateSignatureOutput>(
      'create_signature',
      'signatures.create',
      'POST',
      'signatures',
    ),
    update: mutation<UpdateSignatureInput, UpdateSignatureOutput>(
      'update_signature',
      'signatures.update',
      'PATCH',
      'signatures',
      { empty: true },
    ),
    delete: mutation<DeleteSignatureInput, DeleteSignatureOutput>(
      'delete_signature',
      'signatures.delete',
      'DELETE',
      'signatures',
      { empty: true },
    ),
  },
  admin: {
    invites: {
      get: query<InviteInput, InviteOutput, 'PermissionError' | 'DoesNotExistError'>(
        'invite',
        'admin.invites.get',
        'GET',
        'admin/invites/{name}',
      ),
      update: mutation<
        UpdateInviteInput,
        UpdateInviteOutput,
        'BadRequest' | 'PermissionError' | 'DoesNotExistError'
      >('update_invite', 'admin.invites.update', 'PATCH', 'admin/invites/{name}', { empty: true }),
      send: mutation<
        SendInviteInput,
        SendInviteOutput,
        'BadRequest' | 'PermissionError' | 'DoesNotExistError'
      >('send_invite', 'admin.invites.send', 'POST', 'admin/invites/{name}/send', { empty: true }),
      list: page<
        GetAccountRequestsInput,
        GetAccountRequestsOutput,
        GetAccountRequestsOutput['items'][number],
        'PermissionError' | 'ValidationError'
      >(
        { offset: 'start', rows: 'items', total: 'total' },
        'get_account_requests',
        'admin.invites.list',
        'POST',
        '/api/method/suite.mail.api.admin.get_account_requests',
        { envelope: 'message' },
      ),
    },
    domains: {
      list: page<
        GetDomainsInput,
        GetDomainsOutput,
        GetDomainsOutput['items'][number],
        'PermissionError' | 'ValidationError'
      >(
        { offset: 'start', rows: 'items', total: 'total' },
        'get_domains',
        'admin.domains.list',
        'POST',
        '/api/method/suite.mail.api.admin.get_domains',
        { envelope: 'message' },
      ),
      create: mutation<AddDomainInput, AddDomainOutput, 'PermissionError' | 'ValidationError'>(
        'add_domain',
        'admin.domains.create',
        'POST',
        '/api/method/suite.mail.api.admin.add_domain',
        { envelope: 'message' },
      ),
      delete: mutation<
        DeleteDomainInput,
        DeleteDomainOutput,
        'PermissionError' | 'ValidationError'
      >(
        'delete_domain',
        'admin.domains.delete',
        'POST',
        '/api/method/suite.mail.api.admin.delete_domain',
        { envelope: 'message', empty: true },
      ),
      get: query<GetDomainInput, GetDomainOutput, 'PermissionError' | 'ValidationError'>(
        'get_domain',
        'admin.domains.get',
        'POST',
        '/api/method/suite.mail.api.admin.get_domain',
        { envelope: 'message' },
      ),
      dnsCsv: query<
        GetDomainDnsCsvInput,
        GetDomainDnsCsvOutput,
        'PermissionError' | 'ValidationError'
      >(
        'get_domain_dns_csv',
        'admin.domains.dnsCsv',
        'POST',
        '/api/method/suite.mail.api.admin.get_domain_dns_csv',
        { envelope: 'message' },
      ),
      dnsJson: query<
        GetDomainDnsJsonInput,
        GetDomainDnsJsonOutput,
        'PermissionError' | 'ValidationError'
      >(
        'get_domain_dns_json',
        'admin.domains.dnsJson',
        'POST',
        '/api/method/suite.mail.api.admin.get_domain_dns_json',
        { envelope: 'message' },
      ),
      dnsZone: query<
        GetDomainDnsZoneInput,
        GetDomainDnsZoneOutput,
        'PermissionError' | 'ValidationError'
      >(
        'get_domain_dns_zone',
        'admin.domains.dnsZone',
        'POST',
        '/api/method/suite.mail.api.admin.get_domain_dns_zone',
        { envelope: 'message' },
      ),
      ownershipRecord: query<
        GetDomainOwnershipRecordInput,
        GetDomainOwnershipRecordOutput,
        'PermissionError' | 'ValidationError'
      >(
        'get_domain_ownership_record',
        'admin.domains.ownershipRecord',
        'POST',
        '/api/method/suite.mail.api.admin.get_domain_ownership_record',
        { envelope: 'message' },
      ),
      enabled: query<
        GetEnabledDomainsInput,
        GetEnabledDomainsOutput,
        'PermissionError' | 'ValidationError'
      >(
        'get_enabled_domains',
        'admin.domains.enabled',
        'POST',
        '/api/method/suite.mail.api.admin.get_enabled_domains',
        { envelope: 'message' },
      ),
      setEnabled: mutation<
        SetDomainEnabledInput,
        SetDomainEnabledOutput,
        'PermissionError' | 'ValidationError'
      >(
        'set_domain_enabled',
        'admin.domains.setEnabled',
        'POST',
        '/api/method/suite.mail.api.admin.set_domain_enabled',
        { envelope: 'message' },
      ),
      update: mutation<
        UpdateDomainInput,
        UpdateDomainOutput,
        'PermissionError' | 'ValidationError'
      >(
        'update_domain',
        'admin.domains.update',
        'POST',
        '/api/method/suite.mail.api.admin.update_domain',
        { envelope: 'message' },
      ),
      verify: mutation<
        VerifyDomainInput,
        VerifyDomainOutput,
        'PermissionError' | 'ValidationError'
      >(
        'verify_domain',
        'admin.domains.verify',
        'POST',
        '/api/method/suite.mail.api.admin.verify_domain',
        { envelope: 'message' },
      ),
    },
    members: {
      list: page<
        GetMembersInput,
        GetMembersOutput,
        GetMembersOutput['items'][number],
        'PermissionError' | 'ValidationError'
      >(
        { offset: 'start', rows: 'items', total: 'total' },
        'get_members',
        'admin.members.list',
        'POST',
        '/api/method/suite.mail.api.admin.get_members',
        { envelope: 'message' },
      ),
      create: mutation<AddMemberInput, AddMemberOutput, 'PermissionError' | 'ValidationError'>(
        'add_member',
        'admin.members.create',
        'POST',
        '/api/method/suite.mail.api.admin.add_member',
        { envelope: 'message' },
      ),
      addEmail: mutation<
        AddMemberEmailInput,
        AddMemberEmailOutput,
        'PermissionError' | 'ValidationError'
      >(
        'add_member_email',
        'admin.members.addEmail',
        'POST',
        '/api/method/suite.mail.api.admin.add_member_email',
        { envelope: 'message', empty: true },
      ),
      changePassword: mutation<
        ChangeMemberPasswordInput,
        ChangeMemberPasswordOutput,
        'PermissionError' | 'ValidationError'
      >(
        'change_member_password',
        'admin.members.changePassword',
        'POST',
        '/api/method/suite.mail.api.admin.change_member_password',
        { envelope: 'message', empty: true },
      ),
      convertToGroup: mutation<
        ConvertMemberToGroupInput,
        ConvertMemberToGroupOutput,
        'PermissionError' | 'ValidationError'
      >(
        'convert_member_to_group',
        'admin.members.convertToGroup',
        'POST',
        '/api/method/suite.mail.api.admin.convert_member_to_group',
        { envelope: 'message' },
      ),
      deleteAccountRequests: mutation<
        DeleteAccountRequestsInput,
        DeleteAccountRequestsOutput,
        'PermissionError' | 'ValidationError'
      >(
        'delete_account_requests',
        'admin.members.deleteAccountRequests',
        'POST',
        '/api/method/suite.mail.api.admin.delete_account_requests',
        { envelope: 'message', empty: true },
      ),
      removeFailedCreation: mutation<
        RemoveFailedCreationInput,
        RemoveFailedCreationOutput,
        'PermissionError' | 'ValidationError'
      >(
        'remove_failed_creation',
        'admin.members.removeFailedCreation',
        'POST',
        '/api/method/suite.mail.api.admin.remove_failed_creation',
        { envelope: 'message', empty: true },
      ),
      retryCreation: mutation<
        RetryAccountCreationInput,
        RetryAccountCreationOutput,
        'PermissionError' | 'ValidationError'
      >(
        'retry_account_creation',
        'admin.members.retryCreation',
        'POST',
        '/api/method/suite.mail.api.admin.retry_account_creation',
        { envelope: 'message' },
      ),
      delete: mutation<
        DeleteMembersInput,
        DeleteMembersOutput,
        'PermissionError' | 'ValidationError'
      >(
        'delete_members',
        'admin.members.delete',
        'POST',
        '/api/method/suite.mail.api.admin.delete_members',
        { envelope: 'message' },
      ),
      disable: mutation<
        DisableMembersInput,
        DisableMembersOutput,
        'PermissionError' | 'ValidationError'
      >(
        'disable_members',
        'admin.members.disable',
        'POST',
        '/api/method/suite.mail.api.admin.disable_members',
        { envelope: 'message' },
      ),
      enable: mutation<
        EnableMembersInput,
        EnableMembersOutput,
        'PermissionError' | 'ValidationError'
      >(
        'enable_members',
        'admin.members.enable',
        'POST',
        '/api/method/suite.mail.api.admin.enable_members',
        { envelope: 'message' },
      ),
      options: query<
        GetAccountOptionsInput,
        GetAccountOptionsOutput,
        'PermissionError' | 'ValidationError'
      >(
        'get_account_options',
        'admin.members.options',
        'POST',
        '/api/method/suite.mail.api.admin.get_account_options',
        { envelope: 'message' },
      ),
      accounts: query<GetAccountsInput, GetAccountsOutput, 'PermissionError' | 'ValidationError'>(
        'get_accounts',
        'admin.members.accounts',
        'POST',
        '/api/method/suite.mail.api.admin.get_accounts',
        { envelope: 'message' },
      ),
      get: query<GetMemberInput, GetMemberOutput, 'PermissionError' | 'ValidationError'>(
        'get_member',
        'admin.members.get',
        'POST',
        '/api/method/suite.mail.api.admin.get_member',
        { envelope: 'message' },
      ),
      removeEmail: mutation<
        RemoveMemberEmailInput,
        RemoveMemberEmailOutput,
        'PermissionError' | 'ValidationError'
      >(
        'remove_member_email',
        'admin.members.removeEmail',
        'POST',
        '/api/method/suite.mail.api.admin.remove_member_email',
        { envelope: 'message', empty: true },
      ),
      setEmailEnabled: mutation<
        SetMemberEmailEnabledInput,
        SetMemberEmailEnabledOutput,
        'PermissionError' | 'ValidationError'
      >(
        'set_member_email_enabled',
        'admin.members.setEmailEnabled',
        'POST',
        '/api/method/suite.mail.api.admin.set_member_email_enabled',
        { envelope: 'message', empty: true },
      ),
      setReceivingEnabled: mutation<
        SetMemberReceivingEnabledInput,
        SetMemberReceivingEnabledOutput,
        'PermissionError' | 'ValidationError'
      >(
        'set_member_receiving_enabled',
        'admin.members.setReceivingEnabled',
        'POST',
        '/api/method/suite.mail.api.admin.set_member_receiving_enabled',
        { envelope: 'message', empty: true },
      ),
      update: mutation<
        UpdateMemberInput,
        UpdateMemberOutput,
        'PermissionError' | 'ValidationError'
      >(
        'update_member',
        'admin.members.update',
        'POST',
        '/api/method/suite.mail.api.admin.update_member',
        { envelope: 'message', empty: true },
      ),
    },
    groups: {
      list: page<
        GetGroupsInput,
        GetGroupsOutput,
        GetGroupsOutput['items'][number],
        'PermissionError' | 'ValidationError'
      >(
        { offset: 'start', rows: 'items', total: 'total' },
        'get_groups',
        'admin.groups.list',
        'POST',
        '/api/method/suite.mail.api.admin.get_groups',
        { envelope: 'message' },
      ),
      create: mutation<AddGroupInput, AddGroupOutput, 'PermissionError' | 'ValidationError'>(
        'add_group',
        'admin.groups.create',
        'POST',
        '/api/method/suite.mail.api.admin.add_group',
        { envelope: 'message' },
      ),
      addEmail: mutation<
        AddGroupEmailInput,
        AddGroupEmailOutput,
        'PermissionError' | 'ValidationError'
      >(
        'add_group_email',
        'admin.groups.addEmail',
        'POST',
        '/api/method/suite.mail.api.admin.add_group_email',
        { envelope: 'message', empty: true },
      ),
      addMembers: mutation<
        AddGroupMembersInput,
        AddGroupMembersOutput,
        'PermissionError' | 'ValidationError'
      >(
        'add_group_members',
        'admin.groups.addMembers',
        'POST',
        '/api/method/suite.mail.api.admin.add_group_members',
        { envelope: 'message', empty: true },
      ),
      addMemberToGroups: mutation<
        AddMemberToGroupsInput,
        AddMemberToGroupsOutput,
        'PermissionError' | 'ValidationError'
      >(
        'add_member_to_groups',
        'admin.groups.addMemberToGroups',
        'POST',
        '/api/method/suite.mail.api.admin.add_member_to_groups',
        { envelope: 'message', empty: true },
      ),
      convertToAccount: mutation<
        ConvertGroupToMemberInput,
        ConvertGroupToMemberOutput,
        'PermissionError' | 'ValidationError'
      >(
        'convert_group_to_member',
        'admin.groups.convertToAccount',
        'POST',
        '/api/method/suite.mail.api.admin.convert_group_to_member',
        { envelope: 'message' },
      ),
      delete: mutation<
        DeleteGroupsInput,
        DeleteGroupsOutput,
        'PermissionError' | 'ValidationError'
      >(
        'delete_groups',
        'admin.groups.delete',
        'POST',
        '/api/method/suite.mail.api.admin.delete_groups',
        { envelope: 'message', empty: true },
      ),
      get: query<GetGroupInput, GetGroupOutput, 'PermissionError' | 'ValidationError'>(
        'get_group',
        'admin.groups.get',
        'POST',
        '/api/method/suite.mail.api.admin.get_group',
        { envelope: 'message' },
      ),
      removeEmail: mutation<
        RemoveGroupEmailInput,
        RemoveGroupEmailOutput,
        'PermissionError' | 'ValidationError'
      >(
        'remove_group_email',
        'admin.groups.removeEmail',
        'POST',
        '/api/method/suite.mail.api.admin.remove_group_email',
        { envelope: 'message', empty: true },
      ),
      removeMember: mutation<
        RemoveGroupMemberInput,
        RemoveGroupMemberOutput,
        'PermissionError' | 'ValidationError'
      >(
        'remove_group_member',
        'admin.groups.removeMember',
        'POST',
        '/api/method/suite.mail.api.admin.remove_group_member',
        { envelope: 'message', empty: true },
      ),
      removeMemberFromGroup: mutation<
        RemoveMemberFromGroupInput,
        RemoveMemberFromGroupOutput,
        'PermissionError' | 'ValidationError'
      >(
        'remove_member_from_group',
        'admin.groups.removeMemberFromGroup',
        'POST',
        '/api/method/suite.mail.api.admin.remove_member_from_group',
        { envelope: 'message', empty: true },
      ),
      setEmailEnabled: mutation<
        SetGroupEmailEnabledInput,
        SetGroupEmailEnabledOutput,
        'PermissionError' | 'ValidationError'
      >(
        'set_group_email_enabled',
        'admin.groups.setEmailEnabled',
        'POST',
        '/api/method/suite.mail.api.admin.set_group_email_enabled',
        { envelope: 'message', empty: true },
      ),
      setReceivingEnabled: mutation<
        SetGroupReceivingEnabledInput,
        SetGroupReceivingEnabledOutput,
        'PermissionError' | 'ValidationError'
      >(
        'set_group_receiving_enabled',
        'admin.groups.setReceivingEnabled',
        'POST',
        '/api/method/suite.mail.api.admin.set_group_receiving_enabled',
        { envelope: 'message', empty: true },
      ),
      update: mutation<UpdateGroupInput, UpdateGroupOutput, 'PermissionError' | 'ValidationError'>(
        'update_group',
        'admin.groups.update',
        'POST',
        '/api/method/suite.mail.api.admin.update_group',
        { envelope: 'message', empty: true },
      ),
    },
    mailingLists: {
      list: page<
        GetMailingListsInput,
        GetMailingListsOutput,
        GetMailingListsOutput['items'][number],
        'PermissionError' | 'ValidationError'
      >(
        { offset: 'start', rows: 'items', total: 'total' },
        'get_mailing_lists',
        'admin.mailingLists.list',
        'POST',
        '/api/method/suite.mail.api.admin.get_mailing_lists',
        { envelope: 'message' },
      ),
      create: mutation<
        AddMailingListInput,
        AddMailingListOutput,
        'PermissionError' | 'ValidationError'
      >(
        'add_mailing_list',
        'admin.mailingLists.create',
        'POST',
        '/api/method/suite.mail.api.admin.add_mailing_list',
        { envelope: 'message' },
      ),
      addEmail: mutation<
        AddMailingListEmailInput,
        AddMailingListEmailOutput,
        'PermissionError' | 'ValidationError'
      >(
        'add_mailing_list_email',
        'admin.mailingLists.addEmail',
        'POST',
        '/api/method/suite.mail.api.admin.add_mailing_list_email',
        { envelope: 'message', empty: true },
      ),
      addRecipients: mutation<
        AddMailingListRecipientsInput,
        AddMailingListRecipientsOutput,
        'PermissionError' | 'ValidationError'
      >(
        'add_mailing_list_recipients',
        'admin.mailingLists.addRecipients',
        'POST',
        '/api/method/suite.mail.api.admin.add_mailing_list_recipients',
        { envelope: 'message', empty: true },
      ),
      addMemberToMailingLists: mutation<
        AddMemberToMailingListsInput,
        AddMemberToMailingListsOutput,
        'PermissionError' | 'ValidationError'
      >(
        'add_member_to_mailing_lists',
        'admin.mailingLists.addMemberToMailingLists',
        'POST',
        '/api/method/suite.mail.api.admin.add_member_to_mailing_lists',
        { envelope: 'message', empty: true },
      ),
      delete: mutation<
        DeleteMailingListsInput,
        DeleteMailingListsOutput,
        'PermissionError' | 'ValidationError'
      >(
        'delete_mailing_lists',
        'admin.mailingLists.delete',
        'POST',
        '/api/method/suite.mail.api.admin.delete_mailing_lists',
        { envelope: 'message', empty: true },
      ),
      get: query<GetMailingListInput, GetMailingListOutput, 'PermissionError' | 'ValidationError'>(
        'get_mailing_list',
        'admin.mailingLists.get',
        'POST',
        '/api/method/suite.mail.api.admin.get_mailing_list',
        { envelope: 'message' },
      ),
      removeEmail: mutation<
        RemoveMailingListEmailInput,
        RemoveMailingListEmailOutput,
        'PermissionError' | 'ValidationError'
      >(
        'remove_mailing_list_email',
        'admin.mailingLists.removeEmail',
        'POST',
        '/api/method/suite.mail.api.admin.remove_mailing_list_email',
        { envelope: 'message', empty: true },
      ),
      removeRecipient: mutation<
        RemoveMailingListRecipientInput,
        RemoveMailingListRecipientOutput,
        'PermissionError' | 'ValidationError'
      >(
        'remove_mailing_list_recipient',
        'admin.mailingLists.removeRecipient',
        'POST',
        '/api/method/suite.mail.api.admin.remove_mailing_list_recipient',
        { envelope: 'message', empty: true },
      ),
      removeMemberFromMailingList: mutation<
        RemoveMemberFromMailingListInput,
        RemoveMemberFromMailingListOutput,
        'PermissionError' | 'ValidationError'
      >(
        'remove_member_from_mailing_list',
        'admin.mailingLists.removeMemberFromMailingList',
        'POST',
        '/api/method/suite.mail.api.admin.remove_member_from_mailing_list',
        { envelope: 'message', empty: true },
      ),
      setEmailEnabled: mutation<
        SetMailingListEmailEnabledInput,
        SetMailingListEmailEnabledOutput,
        'PermissionError' | 'ValidationError'
      >(
        'set_mailing_list_email_enabled',
        'admin.mailingLists.setEmailEnabled',
        'POST',
        '/api/method/suite.mail.api.admin.set_mailing_list_email_enabled',
        { envelope: 'message', empty: true },
      ),
      update: mutation<
        UpdateMailingListInput,
        UpdateMailingListOutput,
        'PermissionError' | 'ValidationError'
      >(
        'update_mailing_list',
        'admin.mailingLists.update',
        'POST',
        '/api/method/suite.mail.api.admin.update_mailing_list',
        { envelope: 'message', empty: true },
      ),
    },
    recipients: {
      list: page<
        GetMailingListRecipientsInput,
        GetMailingListRecipientsOutput,
        GetMailingListRecipientsOutput['items'][number],
        'PermissionError' | 'ValidationError'
      >(
        { offset: 'start', rows: 'items', total: 'total' },
        'get_mailing_list_recipients',
        'admin.recipients.list',
        'POST',
        '/api/method/suite.mail.api.admin.get_mailing_list_recipients',
        { envelope: 'message' },
      ),
    },
    dmarc: {
      list: page<
        GetDmarcReportsInput,
        GetDmarcReportsOutput,
        GetDmarcReportsOutput['items'][number],
        'PermissionError' | 'ValidationError'
      >(
        { offset: 'start', rows: 'items', total: 'total' },
        'get_dmarc_reports',
        'admin.dmarc.list',
        'POST',
        '/api/method/suite.mail.api.admin.get_dmarc_reports',
        { envelope: 'message' },
      ),
      get: query<GetDmarcReportInput, GetDmarcReportOutput, 'PermissionError' | 'ValidationError'>(
        'get_dmarc_report',
        'admin.dmarc.get',
        'POST',
        '/api/method/suite.mail.api.admin.get_dmarc_report',
        { envelope: 'message' },
      ),
      summary: query<
        GetDmarcSummaryInput,
        GetDmarcSummaryOutput,
        'PermissionError' | 'ValidationError'
      >(
        'get_dmarc_summary',
        'admin.dmarc.summary',
        'POST',
        '/api/method/suite.mail.api.admin.get_dmarc_summary',
        { envelope: 'message' },
      ),
    },
    tls: {
      list: page<
        GetTlsReportsInput,
        GetTlsReportsOutput,
        GetTlsReportsOutput['items'][number],
        'PermissionError' | 'ValidationError'
      >(
        { offset: 'start', rows: 'items', total: 'total' },
        'get_tls_reports',
        'admin.tls.list',
        'POST',
        '/api/method/suite.mail.api.admin.get_tls_reports',
        { envelope: 'message' },
      ),
      get: query<GetTlsReportInput, GetTlsReportOutput, 'PermissionError' | 'ValidationError'>(
        'get_tls_report',
        'admin.tls.get',
        'POST',
        '/api/method/suite.mail.api.admin.get_tls_report',
        { envelope: 'message' },
      ),
      summary: query<
        GetTlsSummaryInput,
        GetTlsSummaryOutput,
        'PermissionError' | 'ValidationError'
      >(
        'get_tls_summary',
        'admin.tls.summary',
        'POST',
        '/api/method/suite.mail.api.admin.get_tls_summary',
        { envelope: 'message' },
      ),
    },
    credentials: {
      list: query<
        GetMemberCredentialsInput,
        GetMemberCredentialsOutput,
        'PermissionError' | 'ValidationError' | 'DoesNotExistError'
      >(
        'get_member_credentials',
        'admin.credentials.list',
        'POST',
        '/api/method/suite.mail.api.credentials.get_member_credentials',
        { envelope: 'message' },
      ),
      create: mutation<
        CreateMemberCredentialInput,
        CreateMemberCredentialOutput,
        'PermissionError' | 'ValidationError' | 'DoesNotExistError'
      >(
        'create_member_credential',
        'admin.credentials.create',
        'POST',
        '/api/method/suite.mail.api.credentials.create_member_credential',
        { envelope: 'message' },
      ),
      revoke: mutation<
        RevokeMemberCredentialInput,
        RevokeMemberCredentialOutput,
        'PermissionError' | 'ValidationError' | 'DoesNotExistError'
      >(
        'revoke_member_credential',
        'admin.credentials.revoke',
        'POST',
        '/api/method/suite.mail.api.credentials.revoke_member_credential',
        { envelope: 'message', empty: true },
      ),
      renewSuiteLogin: mutation<
        RenewMemberSuiteLoginInput,
        RenewMemberSuiteLoginOutput,
        'PermissionError' | 'ValidationError' | 'DoesNotExistError'
      >(
        'renew_member_suite_login',
        'admin.credentials.renewSuiteLogin',
        'POST',
        '/api/method/suite.mail.api.credentials.renew_member_suite_login',
        { envelope: 'message', empty: true },
      ),
    },
    overview: {
      get: query<GetOverviewInput, GetOverviewOutput, 'PermissionError'>(
        'get_overview',
        'admin.overview.get',
        'POST',
        '/api/method/suite.mail.api.admin.get_overview',
        { envelope: 'message' },
      ),
    },
  },
  contacts: {
    get: query<ContactInput, ContactOutput>('contact', 'contacts.get', 'GET', 'contacts/card'),
    update: mutation<UpdateContactInput, UpdateContactOutput>(
      'update_contact',
      'contacts.update',
      'PATCH',
      'contacts/card',
      { empty: true },
    ),
    suggest: query<GetEmailSuggestionsInput, GetEmailSuggestionsOutput, 'PermissionError'>(
      'get_email_suggestions',
      'contacts.suggest',
      'POST',
      '/api/method/suite.mail.api.mail.get_email_suggestions',
      { envelope: 'message' },
    ),
    list: page<
      GetContactCardsInput,
      GetContactCardsOutput,
      GetContactCardsOutput['rows'][number],
      'PermissionError' | 'ValidationError'
    >(
      { offset: 'start', rows: 'rows', total: 'total' },
      'get_contact_cards',
      'contacts.list',
      'POST',
      '/api/method/suite.mail.api.contacts.get_contact_cards',
      { envelope: 'message' },
    ),
    emails: query<GetContactsInput, GetContactsOutput, 'PermissionError' | 'ValidationError'>(
      'get_contacts',
      'contacts.emails',
      'POST',
      '/api/method/suite.mail.api.contacts.get_contacts',
      { envelope: 'message' },
    ),
    create: mutation<
      AddContactCardInput,
      AddContactCardOutput,
      'PermissionError' | 'ValidationError'
    >(
      'add_contact_card',
      'contacts.create',
      'POST',
      '/api/method/suite.mail.doctype.contact_card.contact_card.add_contact_card',
      { envelope: 'message' },
    ),
    delete: mutation<
      DeleteContactCardsInput,
      DeleteContactCardsOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_contact_cards',
      'contacts.delete',
      'POST',
      '/api/method/suite.mail.doctype.contact_card.contact_card.delete_contact_cards',
      { envelope: 'message', empty: true },
    ),
    addToBook: mutation<
      ContactCardAddToAddressBookInput,
      ContactCardAddToAddressBookOutput,
      'PermissionError' | 'ValidationError'
    >(
      'contact_card_add_to_address_book',
      'contacts.addToBook',
      'POST',
      '/api/method/suite.mail.doctype.contact_card.contact_card.contact_card_add_to_address_book',
      { envelope: 'message', empty: true },
    ),
    removeFromBook: mutation<
      ContactCardRemoveFromAddressBookInput,
      ContactCardRemoveFromAddressBookOutput,
      'PermissionError' | 'ValidationError'
    >(
      'contact_card_remove_from_address_book',
      'contacts.removeFromBook',
      'POST',
      '/api/method/suite.mail.doctype.contact_card.contact_card.contact_card_remove_from_address_book',
      { envelope: 'message', empty: true },
    ),
  },
  addressBooks: {
    get: query<BookInput, BookOutput>('book', 'addressBooks.get', 'GET', 'address-books/book'),
    update: mutation<UpdateBookInput, UpdateBookOutput>(
      'update_book',
      'addressBooks.update',
      'PATCH',
      'address-books/book',
      { empty: true },
    ),
    list: query<
      GetAddressBooksInput,
      GetAddressBooksOutput,
      'PermissionError' | 'AuthenticationError'
    >(
      'get_address_books',
      'addressBooks.list',
      'POST',
      '/api/method/suite.mail.api.contacts.get_address_books',
      { envelope: 'message' },
    ),
    contactCount: query<
      GetAddressBookContactCountInput,
      GetAddressBookContactCountOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_address_book_contact_count',
      'addressBooks.contactCount',
      'POST',
      '/api/method/suite.mail.api.contacts.get_address_book_contact_count',
      { envelope: 'message' },
    ),
    create: mutation<
      AddAddressBookInput,
      AddAddressBookOutput,
      'PermissionError' | 'ValidationError'
    >(
      'add_address_book',
      'addressBooks.create',
      'POST',
      '/api/method/suite.mail.doctype.address_book.address_book.add_address_book',
      { envelope: 'message' },
    ),
    delete: mutation<
      DeleteAddressBooksInput,
      DeleteAddressBooksOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_address_books',
      'addressBooks.delete',
      'POST',
      '/api/method/suite.mail.doctype.address_book.address_book.delete_address_books',
      { envelope: 'message', empty: true },
    ),
  },
  push: {
    picture: query<
      NotificationPictureInput,
      NotificationPictureOutput,
      'DoesNotExistError' | 'RateLimitExceededError'
    >('notification_picture', 'push.picture', 'GET', 'notification-pictures/{token}', {
      bytes: true,
    }),
    list: query<
      FetchPushSubscriptionsInput,
      FetchPushSubscriptionsOutput,
      'PermissionError' | 'ValidationError'
    >(
      'fetch_push_subscriptions',
      'push.list',
      'POST',
      '/api/method/suite.mail.doctype.push_subscription.push_subscription.fetch_push_subscriptions',
      { envelope: 'message' },
    ),
    create: mutation<
      AddPushSubscriptionInput,
      AddPushSubscriptionOutput,
      'PermissionError' | 'ValidationError'
    >(
      'add_push_subscription',
      'push.create',
      'POST',
      '/api/method/suite.mail.doctype.push_subscription.push_subscription.add_push_subscription',
      { envelope: 'message' },
    ),
    renew: mutation<
      RenewPushSubscriptionInput,
      RenewPushSubscriptionOutput,
      'PermissionError' | 'ValidationError'
    >(
      'renew_push_subscription',
      'push.renew',
      'POST',
      '/api/method/suite.mail.doctype.push_subscription.push_subscription.renew_push_subscription',
      { envelope: 'message', empty: true },
    ),
    delete: mutation<
      DeletePushSubscriptionsInput,
      DeletePushSubscriptionsOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_push_subscriptions',
      'push.delete',
      'POST',
      '/api/method/suite.mail.doctype.push_subscription.push_subscription.bulk_delete',
      { envelope: 'message', empty: true },
    ),
  },
  account: {
    get: query<GetUserInfoInput, GetUserInfoOutput, 'PermissionError' | 'AuthenticationError'>(
      'get_user_info',
      'account.get',
      'POST',
      '/api/method/suite.mail.api.account.get_user_info',
      { envelope: 'message' },
    ),
  },
  unified: {
    folders: query<
      GetUnifiedFoldersInput,
      GetUnifiedFoldersOutput,
      'PermissionError' | 'AuthenticationError'
    >(
      'get_unified_folders',
      'unified.folders',
      'POST',
      '/api/method/suite.mail.api.mail.get_unified_folders',
      { envelope: 'message' },
    ),
    threads: page<
      GetUnifiedThreadsInput,
      GetUnifiedThreadsOutput,
      GetUnifiedThreadsOutput['rows'][number],
      'PermissionError' | 'ValidationError'
    >(
      { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
      'get_unified_threads',
      'unified.threads',
      'POST',
      '/api/method/suite.mail.api.mail.get_unified_threads',
      { envelope: 'message' },
    ),
    tabCounts: query<
      GetUnifiedTabCountsInput,
      GetUnifiedTabCountsOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_unified_tab_counts',
      'unified.tabCounts',
      'POST',
      '/api/method/suite.mail.api.mail.get_unified_tab_counts',
      { envelope: 'message' },
    ),
  },
  participantIdentities: {
    list: query<
      GetParticipantIdentitiesInput,
      GetParticipantIdentitiesOutput,
      'PermissionError' | 'AuthenticationError'
    >(
      'get_participant_identities',
      'participantIdentities.list',
      'POST',
      '/api/method/suite.mail.api.account.get_participant_identities',
      { envelope: 'message' },
    ),
    create: mutation<
      AddParticipantIdentityInput,
      AddParticipantIdentityOutput,
      'PermissionError' | 'ValidationError'
    >(
      'add_participant_identity',
      'participantIdentities.create',
      'POST',
      '/api/method/suite.mail.doctype.participant_identity.participant_identity.add_participant_identity',
      { envelope: 'message' },
    ),
    update: mutation<
      UpdateParticipantIdentityInput,
      UpdateParticipantIdentityOutput,
      'PermissionError' | 'ValidationError'
    >(
      'update_participant_identity',
      'participantIdentities.update',
      'POST',
      '/api/method/suite.mail.doctype.participant_identity.participant_identity.update_participant_identity',
      { envelope: 'message', empty: true },
    ),
    delete: mutation<
      DeleteParticipantIdentitiesInput,
      DeleteParticipantIdentitiesOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_participant_identities',
      'participantIdentities.delete',
      'POST',
      '/api/method/suite.mail.doctype.participant_identity.participant_identity.bulk_delete',
      { envelope: 'message', empty: true },
    ),
  },
  screening: {
    list: query<
      GetScreenedAddressesInput,
      GetScreenedAddressesOutput,
      'PermissionError' | 'AuthenticationError'
    >(
      'get_screened_addresses',
      'screening.list',
      'POST',
      '/api/method/suite.mail.api.mail.get_screened_addresses',
      { envelope: 'message' },
    ),
    global: query<
      GetGlobalScreenedAddressesInput,
      GetGlobalScreenedAddressesOutput,
      'PermissionError' | 'AuthenticationError'
    >(
      'get_global_screened_addresses',
      'screening.global',
      'POST',
      '/api/method/suite.mail.api.mail.get_global_screened_addresses',
      { envelope: 'message' },
    ),
    set: mutation<
      ScreenEmailAddressesInput,
      ScreenEmailAddressesOutput,
      'PermissionError' | 'ValidationError'
    >(
      'screen_email_addresses',
      'screening.set',
      'POST',
      '/api/method/suite.mail.api.mail.screen_email_addresses',
      { envelope: 'message', empty: true },
    ),
    remove: mutation<
      UnscreenEmailAddressesInput,
      UnscreenEmailAddressesOutput,
      'PermissionError' | 'ValidationError'
    >(
      'unscreen_email_addresses',
      'screening.remove',
      'POST',
      '/api/method/suite.mail.api.mail.unscreen_email_addresses',
      { envelope: 'message', empty: true },
    ),
    setAddress: mutation<
      ScreenEmailAddressInput,
      ScreenEmailAddressOutput,
      'PermissionError' | 'ValidationError'
    >(
      'screen_email_address',
      'screening.setAddress',
      'POST',
      '/api/method/suite.mail.api.mail.screen_email_address',
      { envelope: 'message', empty: true },
    ),
    block: mutation<BlockSendersInput, BlockSendersOutput, 'PermissionError' | 'ValidationError'>(
      'block_senders',
      'screening.block',
      'POST',
      '/api/method/suite.mail.api.mail.block_senders',
      { envelope: 'message' },
    ),
    junkInbox: mutation<
      JunkSendersInboxMailInput,
      JunkSendersInboxMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'junk_senders_inbox_mail',
      'screening.junkInbox',
      'POST',
      '/api/method/suite.mail.api.mail.junk_senders_inbox_mail',
      { envelope: 'message' },
    ),
  },
  sieve: {
    list: query<
      GetSieveScriptsInput,
      GetSieveScriptsOutput,
      'PermissionError' | 'AuthenticationError'
    >(
      'get_sieve_scripts',
      'sieve.list',
      'POST',
      '/api/method/suite.mail.api.sieve.get_sieve_scripts',
      { envelope: 'message' },
    ),
    create: mutation<
      CreateSieveScriptInput,
      CreateSieveScriptOutput,
      'PermissionError' | 'ValidationError'
    >(
      'create_sieve_script',
      'sieve.create',
      'POST',
      '/api/method/suite.mail.api.sieve.create_sieve_script',
      { envelope: 'message', empty: true },
    ),
    update: mutation<
      UpdateSieveScriptInput,
      UpdateSieveScriptOutput,
      'PermissionError' | 'ValidationError'
    >(
      'update_sieve_script',
      'sieve.update',
      'POST',
      '/api/method/suite.mail.api.sieve.update_sieve_script',
      { envelope: 'message', empty: true },
    ),
    delete: mutation<
      DeleteSieveScriptInput,
      DeleteSieveScriptOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_sieve_script',
      'sieve.delete',
      'POST',
      '/api/method/suite.mail.api.sieve.delete_sieve_script',
      { envelope: 'message', empty: true },
    ),
    createAutomation: mutation<
      CreateAutomationScriptInput,
      CreateAutomationScriptOutput,
      'PermissionError' | 'ValidationError'
    >(
      'create_automation_script',
      'sieve.createAutomation',
      'POST',
      '/api/method/suite.mail.api.sieve.create_automation_script',
      { envelope: 'message', empty: true },
    ),
    rebuildAutomation: mutation<
      RebuildAutomationScriptForAccountInput,
      RebuildAutomationScriptForAccountOutput,
      'PermissionError' | 'ValidationError'
    >(
      'rebuild_automation_script_for_account',
      'sieve.rebuildAutomation',
      'POST',
      '/api/method/suite.mail.api.sieve.rebuild_automation_script_for_account',
      { envelope: 'message', empty: true },
    ),
  },
  attachments: {
    fromDrive: mutation<
      AttachDriveFilesInput,
      AttachDriveFilesOutput,
      'PermissionError' | 'ValidationError'
    >(
      'attach_drive_files',
      'attachments.fromDrive',
      'POST',
      '/api/method/suite.mail.api.mail.attach_drive_files',
      { envelope: 'message' },
    ),
    download: query<
      FetchAttachmentInput,
      FetchAttachmentOutput,
      'PermissionError' | 'ValidationError'
    >(
      'fetch_attachment',
      'attachments.download',
      'POST',
      '/api/method/suite.mail.api.mail.fetch_attachment',
      { bytes: true },
    ),
    zip: query<
      FetchAttachmentsAsZipInput,
      FetchAttachmentsAsZipOutput,
      'PermissionError' | 'ValidationError'
    >(
      'fetch_attachments_as_zip',
      'attachments.zip',
      'POST',
      '/api/method/suite.mail.api.mail.fetch_attachments_as_zip',
      { bytes: true },
    ),
  },
  changes: {
    sync: mutation<SyncChangesInput, SyncChangesOutput, 'PermissionError' | 'AuthenticationError'>(
      'sync_changes',
      'changes.sync',
      'POST',
      '/api/method/suite.mail.api.mail.sync_changes',
      { envelope: 'message' },
    ),
  },
  calendar: {
    clientConfig: query<
      GetCalendarClientConfigInput,
      GetCalendarClientConfigOutput,
      'PermissionError'
    >(
      'get_calendar_client_config',
      'calendar.clientConfig',
      'POST',
      '/api/method/suite.mail.api.account.get_calendar_client_config',
      { envelope: 'message' },
    ),
  },
  messages: {
    recentFrom: query<GetRecentThreadsFromInput, GetRecentThreadsFromOutput, 'PermissionError'>(
      'get_recent_threads_from',
      'messages.recentFrom',
      'POST',
      '/api/method/suite.mail.api.mail.get_recent_threads_from',
      { envelope: 'message' },
    ),
    clearList: mutation<ClearListInput, ClearListOutput, 'PermissionError' | 'ValidationError'>(
      'clear_list',
      'messages.clearList',
      'POST',
      '/api/method/suite.mail.api.mail.clear_list',
      { envelope: 'message' },
    ),
    read: query<ReadMessagesInput, ReadMessagesOutput, 'PermissionError' | 'ValidationError'>(
      'read_messages',
      'messages.read',
      'POST',
      '/api/method/suite.mail.api.mail.read_messages',
      { envelope: 'message' },
    ),
    search: page<
      SearchMailsInput,
      SearchMailsOutput,
      SearchMailsOutput['rows'][number],
      'PermissionError' | 'ValidationError'
    >(
      { offset: 'start', rows: 'rows', total: 'total' },
      'search_mails',
      'messages.search',
      'POST',
      '/api/method/suite.mail.api.mail.search_mails',
      { envelope: 'message' },
    ),
    junkAndTrashCount: query<
      CountJunkAndTrashMatchesInput,
      CountJunkAndTrashMatchesOutput,
      'PermissionError' | 'ValidationError'
    >(
      'count_junk_and_trash_matches',
      'messages.junkAndTrashCount',
      'POST',
      '/api/method/suite.mail.api.mail.count_junk_and_trash_matches',
      { envelope: 'message' },
    ),
    mime: query<GetMimeMessageInput, GetMimeMessageOutput, 'PermissionError' | 'ValidationError'>(
      'get_mime_message',
      'messages.mime',
      'POST',
      '/api/method/suite.mail.api.mail.get_mime_message',
      { envelope: 'message' },
    ),
    unsubscribeOptions: query<
      GetUnsubscribeOptionsInput,
      GetUnsubscribeOptionsOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_unsubscribe_options',
      'messages.unsubscribeOptions',
      'POST',
      '/api/method/suite.mail.api.mail.get_unsubscribe_options',
      { envelope: 'message' },
    ),
    fromFirstTimeSenders: query<
      GetFirstTimeSenderMailInput,
      GetFirstTimeSenderMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_first_time_sender_mail',
      'messages.fromFirstTimeSenders',
      'POST',
      '/api/method/suite.mail.api.mail.get_first_time_sender_mail',
      { envelope: 'message' },
    ),
    unsubscribe: mutation<
      UnsubscribeMailInput,
      UnsubscribeMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'unsubscribe_mail',
      'messages.unsubscribe',
      'POST',
      '/api/method/suite.mail.api.mail.unsubscribe_mail',
      { envelope: 'message' },
    ),
    deliveryStatus: query<
      GetDeliveryStatusInput,
      GetDeliveryStatusOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_delivery_status',
      'messages.deliveryStatus',
      'POST',
      '/api/method/suite.mail.api.mail.get_delivery_status',
      { envelope: 'message' },
    ),
    create: mutation<CreateMailInput, CreateMailOutput, 'PermissionError' | 'ValidationError'>(
      'create_mail',
      'messages.create',
      'POST',
      '/api/method/suite.mail.api.mail.create_mail',
      { envelope: 'message' },
    ),
    react: mutation<ReactInput, ReactOutput, 'PermissionError' | 'ValidationError'>(
      'react',
      'messages.react',
      'POST',
      '/api/method/suite.mail.api.mail.react',
      { envelope: 'message' },
    ),
    updateDraft: mutation<
      UpdateDraftMailInput,
      UpdateDraftMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'update_draft_mail',
      'messages.updateDraft',
      'POST',
      '/api/method/suite.mail.api.mail.update_draft_mail',
      { envelope: 'message' },
    ),
    deleteDraft: mutation<DeleteMailInput, DeleteMailOutput, 'PermissionError' | 'ValidationError'>(
      'delete_mail',
      'messages.deleteDraft',
      'POST',
      '/api/method/suite.mail.api.mail.delete_mail',
      { envelope: 'message', empty: true },
    ),
    flag: mutation<SetFlaggedInput, SetFlaggedOutput, 'PermissionError' | 'ValidationError'>(
      'set_flagged',
      'messages.flag',
      'POST',
      '/api/method/suite.mail.api.mail.set_flagged',
      { envelope: 'message' },
    ),
    pin: mutation<PinMailsInput, PinMailsOutput, 'PermissionError' | 'ValidationError'>(
      'pin_mails',
      'messages.pin',
      'POST',
      '/api/method/suite.mail.api.mail.pin_mails',
      { envelope: 'message' },
    ),
    snooze: mutation<SnoozeMailsInput, SnoozeMailsOutput, 'PermissionError' | 'ValidationError'>(
      'snooze_mails',
      'messages.snooze',
      'POST',
      '/api/method/suite.mail.api.mail.snooze_mails',
      { envelope: 'message' },
    ),
    unsnooze: mutation<
      UnsnoozeMailsInput,
      UnsnoozeMailsOutput,
      'PermissionError' | 'ValidationError'
    >(
      'unsnooze_mails',
      'messages.unsnooze',
      'POST',
      '/api/method/suite.mail.api.mail.unsnooze_mails',
      { envelope: 'message' },
    ),
    remindIfNoReply: mutation<
      RemindIfNoReplyInput,
      RemindIfNoReplyOutput,
      'PermissionError' | 'ValidationError'
    >(
      'remind_if_no_reply',
      'messages.remindIfNoReply',
      'POST',
      '/api/method/suite.mail.api.mail.remind_if_no_reply',
      { envelope: 'message' },
    ),
    cancelReplyReminder: mutation<
      CancelReplyReminderInput,
      CancelReplyReminderOutput,
      'PermissionError' | 'ValidationError'
    >(
      'cancel_reply_reminder',
      'messages.cancelReplyReminder',
      'POST',
      '/api/method/suite.mail.api.mail.cancel_reply_reminder',
      { envelope: 'message', empty: true },
    ),
    replyReminder: query<
      GetReplyReminderInput,
      GetReplyReminderOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_reply_reminder',
      'messages.replyReminder',
      'POST',
      '/api/method/suite.mail.api.mail.get_reply_reminder',
      { envelope: 'message' },
    ),
    dismissReturned: mutation<
      DismissReturnedMailInput,
      DismissReturnedMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'dismiss_returned_mail',
      'messages.dismissReturned',
      'POST',
      '/api/method/suite.mail.api.mail.dismiss_returned_mail',
      { envelope: 'message' },
    ),
    restoreReturned: mutation<
      RestoreReturnedMailInput,
      RestoreReturnedMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'restore_returned_mail',
      'messages.restoreReturned',
      'POST',
      '/api/method/suite.mail.api.mail.restore_returned_mail',
      { envelope: 'message', empty: true },
    ),
    seen: mutation<SetMailsSeenInput, SetMailsSeenOutput, 'PermissionError' | 'ValidationError'>(
      'set_mails_seen',
      'messages.seen',
      'POST',
      '/api/method/suite.mail.api.mail.set_mails_seen',
      { envelope: 'message' },
    ),
    move: mutation<MoveMailsInput, MoveMailsOutput, 'PermissionError' | 'ValidationError'>(
      'move_mails',
      'messages.move',
      'POST',
      '/api/method/suite.mail.api.mail.move_mails',
      { envelope: 'message', empty: true },
    ),
    file: mutation<FileMailsInput, FileMailsOutput, 'PermissionError' | 'ValidationError'>(
      'file_mails',
      'messages.file',
      'POST',
      '/api/method/suite.mail.api.mail.file_mails',
      { envelope: 'message' },
    ),
    addToFolder: mutation<
      AddMailsToMailboxInput,
      AddMailsToMailboxOutput,
      'PermissionError' | 'ValidationError'
    >(
      'add_mails_to_mailbox',
      'messages.addToFolder',
      'POST',
      '/api/method/suite.mail.api.mail.add_mails_to_mailbox',
      { envelope: 'message', empty: true },
    ),
    removeFromFolder: mutation<
      RemoveMailsFromMailboxInput,
      RemoveMailsFromMailboxOutput,
      'PermissionError' | 'ValidationError'
    >(
      'remove_mails_from_mailbox',
      'messages.removeFromFolder',
      'POST',
      '/api/method/suite.mail.api.mail.remove_mails_from_mailbox',
      { envelope: 'message', empty: true },
    ),
    setFolders: mutation<
      SetMailsMailboxesInput,
      SetMailsMailboxesOutput,
      'PermissionError' | 'ValidationError'
    >(
      'set_mails_mailboxes',
      'messages.setFolders',
      'POST',
      '/api/method/suite.mail.api.mail.set_mails_mailboxes',
      { envelope: 'message', empty: true },
    ),
    spam: mutation<
      SetMailsSpamStatusInput,
      SetMailsSpamStatusOutput,
      'PermissionError' | 'ValidationError'
    >(
      'set_mails_spam_status',
      'messages.spam',
      'POST',
      '/api/method/suite.mail.api.mail.set_mails_spam_status',
      { envelope: 'message' },
    ),
    delete: mutation<DeleteMessagesInput, DeleteMessagesOutput>(
      'delete_messages',
      'messages.delete',
      'POST',
      '/api/method/suite.mail.doctype.mail_message.mail_message.bulk_delete',
      { envelope: 'message', empty: true },
    ),
    download: query<FetchMailAsEmlInput, FetchMailAsEmlOutput>(
      'fetch_mail_as_eml',
      'messages.download',
      'POST',
      '/api/method/suite.mail.api.mail.fetch_mail_as_eml',
      { bytes: true },
    ),
  },
  vacation: {
    get: query<
      GetVacationResponseInput,
      GetVacationResponseOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_vacation_response',
      'vacation.get',
      'POST',
      '/api/method/suite.mail.doctype.vacation_response.vacation_response.get_vacation_response',
      { envelope: 'message' },
    ),
    update: mutation<
      UpdateVacationResponseInput,
      UpdateVacationResponseOutput,
      'PermissionError' | 'ValidationError'
    >(
      'update_vacation_response',
      'vacation.update',
      'POST',
      '/api/method/suite.mail.doctype.vacation_response.vacation_response.update_vacation_response',
      { envelope: 'message', empty: true },
    ),
  },
  credentials: {
    list: query<
      GetOwnCredentialsInput,
      GetOwnCredentialsOutput,
      'PermissionError' | 'ValidationError' | 'DoesNotExistError'
    >(
      'get_own_credentials',
      'credentials.list',
      'POST',
      '/api/method/suite.mail.api.credentials.get_own_credentials',
      { envelope: 'message' },
    ),
    create: mutation<
      CreateOwnCredentialInput,
      CreateOwnCredentialOutput,
      'PermissionError' | 'ValidationError' | 'DoesNotExistError'
    >(
      'create_own_credential',
      'credentials.create',
      'POST',
      '/api/method/suite.mail.api.credentials.create_own_credential',
      { envelope: 'message' },
    ),
    revoke: mutation<
      RevokeOwnCredentialInput,
      RevokeOwnCredentialOutput,
      'PermissionError' | 'ValidationError' | 'DoesNotExistError'
    >(
      'revoke_own_credential',
      'credentials.revoke',
      'POST',
      '/api/method/suite.mail.api.credentials.revoke_own_credential',
      { envelope: 'message', empty: true },
    ),
  },
  threads: {
    list: page<
      GetThreadsInput,
      GetThreadsOutput,
      GetThreadsOutput['rows'][number],
      'PermissionError' | 'ValidationError'
    >(
      { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
      'get_threads',
      'threads.list',
      'POST',
      '/api/method/suite.mail.api.mail.get_threads',
      { envelope: 'message' },
    ),
    open: query<
      OpenConversationInput,
      OpenConversationOutput,
      'PermissionError' | 'ValidationError'
    >(
      'open_conversation',
      'threads.open',
      'POST',
      '/api/method/suite.mail.api.mail.open_conversation',
      { envelope: 'message' },
    ),
    read: query<GetReadThreadsInput, GetReadThreadsOutput, 'PermissionError' | 'ValidationError'>(
      'get_read_threads',
      'threads.read',
      'POST',
      '/api/method/suite.mail.api.mail.get_read_threads',
      { envelope: 'message' },
    ),
  },
  tabs: {
    counts: query<GetTabCountsInput, GetTabCountsOutput, 'PermissionError' | 'ValidationError'>(
      'get_tab_counts',
      'tabs.counts',
      'POST',
      '/api/method/suite.mail.api.mail.get_tab_counts',
      { envelope: 'message' },
    ),
  },
  conversations: {
    act: mutation<
      ActOnConversationsInput,
      ActOnConversationsOutput,
      'PermissionError' | 'ValidationError'
    >(
      'act_on_conversations',
      'conversations.act',
      'POST',
      '/api/method/suite.mail.api.mail.act_on_conversations',
      { envelope: 'message' },
    ),
    undo: mutation<
      UndoConversationActionInput,
      UndoConversationActionOutput,
      'PermissionError' | 'ValidationError'
    >(
      'undo_conversation_action',
      'conversations.undo',
      'POST',
      '/api/method/suite.mail.api.mail.undo_conversation_action',
      { envelope: 'message' },
    ),
    progress: query<
      GetConversationActionProgressInput,
      GetConversationActionProgressOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_conversation_action_progress',
      'conversations.progress',
      'POST',
      '/api/method/suite.mail.api.mail.get_conversation_action_progress',
      { envelope: 'message' },
    ),
  },
  screener: {
    allow: mutation<
      AllowScreeningSendersInput,
      AllowScreeningSendersOutput,
      'PermissionError' | 'ValidationError'
    >(
      'allow_screening_senders',
      'screener.allow',
      'POST',
      '/api/method/suite.mail.api.mail.allow_screening_senders',
      { envelope: 'message' },
    ),
    reject: mutation<
      ScreenOutSendersInput,
      ScreenOutSendersOutput,
      'PermissionError' | 'ValidationError'
    >(
      'screen_out_senders',
      'screener.reject',
      'POST',
      '/api/method/suite.mail.api.mail.screen_out_senders',
      { envelope: 'message' },
    ),
    undo: mutation<
      UndoScreeningVerdictInput,
      UndoScreeningVerdictOutput,
      'PermissionError' | 'ValidationError'
    >(
      'undo_screening_verdict',
      'screener.undo',
      'POST',
      '/api/method/suite.mail.api.mail.undo_screening_verdict',
      { envelope: 'message', empty: true },
    ),
  },
  scheduled: {
    list: page<
      GetSubmissionsInput,
      GetSubmissionsOutput,
      GetSubmissionsOutput['rows'][number],
      'PermissionError' | 'ValidationError'
    >(
      { offset: 'start', rows: 'rows', total: 'total' },
      'get_submissions',
      'scheduled.list',
      'POST',
      '/api/method/suite.mail.api.scheduled.get_submissions',
      { envelope: 'message' },
    ),
    get: query<
      GetScheduledMailInput,
      GetScheduledMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_scheduled_mail',
      'scheduled.get',
      'POST',
      '/api/method/suite.mail.api.scheduled.get_scheduled_mail',
      { envelope: 'message' },
    ),
    reschedule: mutation<
      RescheduleMailInput,
      RescheduleMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'reschedule_mail',
      'scheduled.reschedule',
      'POST',
      '/api/method/suite.mail.api.scheduled.reschedule_mail',
      { envelope: 'message' },
    ),
    sendNow: mutation<
      SendScheduledMailNowInput,
      SendScheduledMailNowOutput,
      'PermissionError' | 'ValidationError'
    >(
      'send_scheduled_mail_now',
      'scheduled.sendNow',
      'POST',
      '/api/method/suite.mail.api.scheduled.send_scheduled_mail_now',
      { envelope: 'message' },
    ),
    cancel: mutation<
      CancelScheduledMailInput,
      CancelScheduledMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'cancel_scheduled_mail',
      'scheduled.cancel',
      'POST',
      '/api/method/suite.mail.api.scheduled.cancel_scheduled_mail',
      { envelope: 'message' },
    ),
    retry: mutation<
      RetryFailedMailInput,
      RetryFailedMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'retry_failed_mail',
      'scheduled.retry',
      'POST',
      '/api/method/suite.mail.api.scheduled.retry_failed_mail',
      { envelope: 'message' },
    ),
    dismiss: mutation<
      DismissFailedMailInput,
      DismissFailedMailOutput,
      'PermissionError' | 'ValidationError'
    >(
      'dismiss_failed_mail',
      'scheduled.dismiss',
      'POST',
      '/api/method/suite.mail.api.scheduled.dismiss_failed_mail',
      { envelope: 'message', empty: true },
    ),
  },
} as const
