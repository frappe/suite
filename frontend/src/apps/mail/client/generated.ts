// Generated from src/apps/mail/client/contract.json. Do not edit.
import type { MutationRef, PageRef, QueryRef } from '@/platform/transport'

export type InboxSummaryOutputAccountUnread = { name: string; unread: number; personal: boolean }

export type InboxSummaryInput = Record<string, never>

export type InboxSummaryOutput = {
  unread: number
  accounts: Array<InboxSummaryOutputAccountUnread>
}

export type InboxSummaryError = never

const operationInboxSummary: QueryRef<InboxSummaryInput, InboxSummaryOutput, InboxSummaryError> = {
  id: 'inbox_summary',
  owner: 'mail',
  kind: 'query',
  publicName: 'inbox.summary',
  method: 'GET',
  path: 'inbox-summary',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('inbox_summary'),
}

export type GetAccountRequestOutputAccountRequest = {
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

export type GetAccountRequestInput = { request_key: string }

export type GetAccountRequestOutput = GetAccountRequestOutputAccountRequest | null

export type GetAccountRequestError = 'RateLimitExceededError'

const operationGetAccountRequest: QueryRef<
  GetAccountRequestInput,
  GetAccountRequestOutput,
  GetAccountRequestError
> = {
  id: 'get_account_request',
  owner: 'mail',
  kind: 'query',
  publicName: 'public.accountRequest',
  method: 'GET',
  path: 'invitations/{request_key}',
  prefix: '/api/suite/mail/',
  pathParams: ['request_key'],
  nodeParams: [],
  entity: null,
  errors: ['RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_account_request'),
}

export type GetAccountSetupOptionsOutputOption = { value: string; label: string }

export type GetAccountSetupOptionsInput = { request_key: string }

export type GetAccountSetupOptionsOutput = {
  locales: Array<GetAccountSetupOptionsOutputOption>
  time_zones: Array<GetAccountSetupOptionsOutputOption>
}

export type GetAccountSetupOptionsError = 'InvitationClosed' | 'RateLimitExceededError'

const operationGetAccountSetupOptions: QueryRef<
  GetAccountSetupOptionsInput,
  GetAccountSetupOptionsOutput,
  GetAccountSetupOptionsError
> = {
  id: 'get_account_setup_options',
  owner: 'mail',
  kind: 'query',
  publicName: 'public.accountOptions',
  method: 'GET',
  path: 'invitations/{request_key}/options',
  prefix: '/api/suite/mail/',
  pathParams: ['request_key'],
  nodeParams: [],
  entity: null,
  errors: ['InvitationClosed', 'RateLimitExceededError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_account_setup_options'),
}

export type CreateAccountInput = {
  first_name: string
  last_name: string
  password: string
  locale?: string | null
  time_zone?: string | null
  request_key: string
}

export type CreateAccountOutput = null

export type CreateAccountError =
  | 'DoesNotExistError'
  | 'InvitationClosed'
  | 'WeakPassword'
  | 'DriveSetupFailed'
  | 'MailboxSetupFailed'
  | 'AccountActivationFailed'
  | 'RateLimitExceededError'

const operationCreateAccount: MutationRef<
  CreateAccountInput,
  CreateAccountOutput,
  CreateAccountError
> = {
  id: 'create_account',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'public.createAccount',
  empty: true,
  method: 'POST',
  path: 'invitations/{request_key}/account',
  prefix: '/api/suite/mail/',
  pathParams: ['request_key'],
  nodeParams: [],
  entity: null,
  errors: [
    'DoesNotExistError',
    'InvitationClosed',
    'WeakPassword',
    'DriveSetupFailed',
    'MailboxSetupFailed',
    'AccountActivationFailed',
    'RateLimitExceededError',
  ],
  loadValidators: async () => (await import('./validators')).validatorsOf('create_account'),
}

export type RegionalPreferencesOutputOption = { value: string; label: string }

export type RegionalPreferencesInput = Record<string, never>

export type RegionalPreferencesOutput = {
  locale: string
  time_zone: string
  locales: Array<RegionalPreferencesOutputOption>
  time_zones: Array<RegionalPreferencesOutputOption>
}

export type RegionalPreferencesError = never

const operationRegionalPreferences: QueryRef<
  RegionalPreferencesInput,
  RegionalPreferencesOutput,
  RegionalPreferencesError
> = {
  id: 'regional_preferences',
  owner: 'mail',
  kind: 'query',
  publicName: 'settings.regional',
  method: 'GET',
  path: 'settings/regional',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('regional_preferences'),
}

export type UpdateRegionalPreferencesInput = { locale: string; time_zone: string }

export type UpdateRegionalPreferencesOutput = null

export type UpdateRegionalPreferencesError = never

const operationUpdateRegionalPreferences: MutationRef<
  UpdateRegionalPreferencesInput,
  UpdateRegionalPreferencesOutput,
  UpdateRegionalPreferencesError
> = {
  id: 'update_regional_preferences',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'settings.updateRegional',
  empty: true,
  method: 'PATCH',
  path: 'settings/regional',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('update_regional_preferences'),
}

export type CredentialsInput = Record<string, never>

export type CredentialsOutput = {
  server_url: string | null
  username: string | null
  backup_email: string | null
  has_password: boolean
}

export type CredentialsError = never

const operationCredentials: QueryRef<CredentialsInput, CredentialsOutput, CredentialsError> = {
  id: 'credentials',
  owner: 'mail',
  kind: 'query',
  publicName: 'settings.credentials',
  method: 'GET',
  path: 'settings/credentials',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('credentials'),
}

export type UpdateCredentialsInput = {
  username: string | null
  backup_email: string | null
  app_password?: string
}

export type UpdateCredentialsOutput = null

export type UpdateCredentialsError = never

const operationUpdateCredentials: MutationRef<
  UpdateCredentialsInput,
  UpdateCredentialsOutput,
  UpdateCredentialsError
> = {
  id: 'update_credentials',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'settings.updateCredentials',
  empty: true,
  method: 'PATCH',
  path: 'settings/credentials',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_credentials'),
}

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

export type UpdatePreferencesError = never

const operationUpdatePreferences: MutationRef<
  UpdatePreferencesInput,
  UpdatePreferencesOutput,
  UpdatePreferencesError
> = {
  id: 'update_preferences',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'settings.updatePreferences',
  empty: true,
  method: 'PATCH',
  path: 'settings/preferences',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_preferences'),
}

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

export type AccountPreferencesError = never

const operationAccountPreferences: QueryRef<
  AccountPreferencesInput,
  AccountPreferencesOutput,
  AccountPreferencesError
> = {
  id: 'account_preferences',
  owner: 'mail',
  kind: 'query',
  publicName: 'settings.account',
  method: 'GET',
  path: 'settings/account',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('account_preferences'),
}

export type UpdateAccountPreferencesInputAccountChanges = {
  create_contacts_after_email_submit?: 0 | 1
  destroy_email_after_submit?: 0 | 1
  destroy_newsletter_after_submit?: 0 | 1
  keep_forwarded_email_in_thread?: 0 | 1
  block_remote_images?: 0 | 1
  on_block_old_mail?: 'Ask' | 'Move to Junk' | 'Keep'
  default_outgoing_email?: string | null
}

export type UpdateAccountPreferencesInput = {
  account: string
  changes: UpdateAccountPreferencesInputAccountChanges
}

export type UpdateAccountPreferencesOutput = null

export type UpdateAccountPreferencesError = never

const operationUpdateAccountPreferences: MutationRef<
  UpdateAccountPreferencesInput,
  UpdateAccountPreferencesOutput,
  UpdateAccountPreferencesError
> = {
  id: 'update_account_preferences',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'settings.updateAccount',
  empty: true,
  method: 'PATCH',
  path: 'settings/account',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('update_account_preferences'),
}

export type SubscribeMailboxInput = { name: string; subscribed: 0 | 1 }

export type SubscribeMailboxOutput = null

export type SubscribeMailboxError = never

const operationSubscribeMailbox: MutationRef<
  SubscribeMailboxInput,
  SubscribeMailboxOutput,
  SubscribeMailboxError
> = {
  id: 'subscribe_mailbox',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'mailboxes.subscribe',
  empty: true,
  method: 'PATCH',
  path: 'settings/mailbox',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('subscribe_mailbox'),
}

export type GetAccountImportsOutputAccountImport = {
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
  results: Array<GetAccountImportsOutputResult>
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

export type GetAccountImportsOutputProviderOption = {
  provider: 'Gmail' | 'Outlook' | 'iCloud' | 'Yahoo' | 'Other'
  authentications: Array<'Password' | 'OAuth' | 'Access Token' | 'Service Account'>
}

export type GetAccountImportsOutputResult = {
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

export type GetAccountImportsOutputSourceOption = {
  source: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  providers: Array<GetAccountImportsOutputProviderOption>
  authentications: Array<'Password' | 'OAuth' | 'Access Token' | 'Service Account'>
  default_port: number | null
  is_upload: boolean
}

export type GetAccountImportsInput = { account: string }

export type GetAccountImportsOutput = {
  is_available: boolean
  sources: Array<GetAccountImportsOutputSourceOption>
  redirect_uri: string
  rows: Array<GetAccountImportsOutputAccountImport>
}

export type GetAccountImportsError = 'BadRequest'

const operationGetAccountImports: QueryRef<
  GetAccountImportsInput,
  GetAccountImportsOutput,
  GetAccountImportsError
> = {
  id: 'get_account_imports',
  owner: 'mail',
  kind: 'query',
  publicName: 'accountImports.list',
  method: 'GET',
  path: 'account-imports',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_account_imports'),
}

export type GetAccountImportHistoryOutputAccountImport = {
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
  results: Array<GetAccountImportHistoryOutputResult>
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

export type GetAccountImportHistoryOutputResult = {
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

export type GetAccountImportHistoryInput = {
  status?: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  source?: 'IMAP' | 'CalDAV' | 'CardDAV' | 'ManageSieve' | 'Maildir' | 'Takeout'
  start?: number
  page_length?: number
}

export type GetAccountImportHistoryOutput = {
  items: Array<GetAccountImportHistoryOutputAccountImport>
  total: number
}

export type GetAccountImportHistoryError = 'BadRequest'

const operationGetAccountImportHistory: PageRef<
  GetAccountImportHistoryInput,
  GetAccountImportHistoryOutputAccountImport,
  GetAccountImportHistoryError,
  GetAccountImportHistoryOutput
> = {
  id: 'get_account_import_history',
  owner: 'mail',
  kind: 'query',
  publicName: 'accountImports.history',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'GET',
  path: 'account-imports/history',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_account_import_history'),
}

export type StartAccountImportOutputResult = {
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
  results: Array<StartAccountImportOutputResult>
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

export type StartAccountImportError =
  'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'

const operationStartAccountImport: MutationRef<
  StartAccountImportInput,
  StartAccountImportOutput,
  StartAccountImportError
> = {
  id: 'start_account_import',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'accountImports.start',
  method: 'POST',
  path: 'account-imports',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('start_account_import'),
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

export type BeginAccountImportSignInError =
  'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'

const operationBeginAccountImportSignIn: MutationRef<
  BeginAccountImportSignInInput,
  BeginAccountImportSignInOutput,
  BeginAccountImportSignInError
> = {
  id: 'begin_account_import_sign_in',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'accountImports.signIn',
  method: 'POST',
  path: 'account-imports/sign-in',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('begin_account_import_sign_in'),
}

export type OpenAccountImportUploadInput = { filename: string; size: number }

export type OpenAccountImportUploadOutput = { upload_id: string; received: number }

export type OpenAccountImportUploadError =
  'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'

const operationOpenAccountImportUpload: MutationRef<
  OpenAccountImportUploadInput,
  OpenAccountImportUploadOutput,
  OpenAccountImportUploadError
> = {
  id: 'open_account_import_upload',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'accountImports.uploads.create',
  method: 'POST',
  path: 'account-imports/uploads',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('open_account_import_upload'),
}

export type UploadAccountImportChunkInput = {
  offset: number
  upload_id: string
  chunk: unknown
} & { chunk: Blob }

export type UploadAccountImportChunkOutput = { upload_id: string; received: number }

export type UploadAccountImportChunkError =
  'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'

const operationUploadAccountImportChunk: MutationRef<
  UploadAccountImportChunkInput,
  UploadAccountImportChunkOutput,
  UploadAccountImportChunkError
> = {
  id: 'upload_account_import_chunk',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'accountImports.uploads.chunk',
  method: 'PUT',
  path: 'account-imports/uploads/{upload_id}/chunk',
  prefix: '/api/suite/mail/',
  pathParams: ['upload_id'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError', 'RateLimitExceededError'],
  body: 'chunk',
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('upload_account_import_chunk'),
}

export type ResumeAccountImportOutputResult = {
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
  results: Array<ResumeAccountImportOutputResult>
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

export type ResumeAccountImportError =
  'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'

const operationResumeAccountImport: MutationRef<
  ResumeAccountImportInput,
  ResumeAccountImportOutput,
  ResumeAccountImportError
> = {
  id: 'resume_account_import',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'accountImports.resume',
  method: 'POST',
  path: 'account-imports/{name}/resume',
  prefix: '/api/suite/mail/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('resume_account_import'),
}

export type CancelAccountImportOutputResult = {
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
  results: Array<CancelAccountImportOutputResult>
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

export type CancelAccountImportError = 'BadRequest' | 'PermissionError' | 'DoesNotExistError'

const operationCancelAccountImport: MutationRef<
  CancelAccountImportInput,
  CancelAccountImportOutput,
  CancelAccountImportError
> = {
  id: 'cancel_account_import',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'accountImports.cancel',
  method: 'POST',
  path: 'account-imports/{name}/cancel',
  prefix: '/api/suite/mail/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('cancel_account_import'),
}

export type GetAccountExportsOutputAccountExport = {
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

export type GetAccountExportsInput = { account: string }

export type GetAccountExportsOutput = {
  is_available: boolean
  rows: Array<GetAccountExportsOutputAccountExport>
}

export type GetAccountExportsError = 'BadRequest'

const operationGetAccountExports: QueryRef<
  GetAccountExportsInput,
  GetAccountExportsOutput,
  GetAccountExportsError
> = {
  id: 'get_account_exports',
  owner: 'mail',
  kind: 'query',
  publicName: 'accountExports.list',
  method: 'GET',
  path: 'account-exports',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_account_exports'),
}

export type GetAccountExportHistoryOutputAccountExport = {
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

export type GetAccountExportHistoryInput = {
  status?: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Cancelled'
  start?: number
  page_length?: number
}

export type GetAccountExportHistoryOutput = {
  items: Array<GetAccountExportHistoryOutputAccountExport>
  total: number
}

export type GetAccountExportHistoryError = 'BadRequest'

const operationGetAccountExportHistory: PageRef<
  GetAccountExportHistoryInput,
  GetAccountExportHistoryOutputAccountExport,
  GetAccountExportHistoryError,
  GetAccountExportHistoryOutput
> = {
  id: 'get_account_export_history',
  owner: 'mail',
  kind: 'query',
  publicName: 'accountExports.history',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'GET',
  path: 'account-exports/history',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_account_export_history'),
}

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

export type StartAccountExportError =
  'BadRequest' | 'PermissionError' | 'DoesNotExistError' | 'RateLimitExceededError'

const operationStartAccountExport: MutationRef<
  StartAccountExportInput,
  StartAccountExportOutput,
  StartAccountExportError
> = {
  id: 'start_account_export',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'accountExports.start',
  method: 'POST',
  path: 'account-exports',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('start_account_export'),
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

export type CancelAccountExportError = 'BadRequest' | 'PermissionError' | 'DoesNotExistError'

const operationCancelAccountExport: MutationRef<
  CancelAccountExportInput,
  CancelAccountExportOutput,
  CancelAccountExportError
> = {
  id: 'cancel_account_export',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'accountExports.cancel',
  method: 'POST',
  path: 'account-exports/{name}/cancel',
  prefix: '/api/suite/mail/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('cancel_account_export'),
}

export type DownloadAccountExportInput = { name: string }

export type DownloadAccountExportOutput = Blob

export type DownloadAccountExportError = 'BadRequest' | 'PermissionError' | 'DoesNotExistError'

const operationDownloadAccountExport: QueryRef<
  DownloadAccountExportInput,
  DownloadAccountExportOutput,
  DownloadAccountExportError
> = {
  id: 'download_account_export',
  owner: 'mail',
  kind: 'query',
  publicName: 'accountExports.download',
  bytes: true,
  method: 'GET',
  path: 'account-exports/{name}/download',
  prefix: '/api/suite/mail/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('download_account_export'),
}

export type SaveIdentityInputAddress = { display_name: string | null; email: string }

export type SaveIdentityInput = {
  account: string
  id: string
  name: string | null
  reply_to: Array<SaveIdentityInputAddress>
  bcc: Array<SaveIdentityInputAddress>
  html_signature: string | null
  signature: string | null
}

export type SaveIdentityOutput = null

export type SaveIdentityError = never

const operationSaveIdentity: MutationRef<SaveIdentityInput, SaveIdentityOutput, SaveIdentityError> =
  {
    id: 'save_identity',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'identities.save',
    empty: true,
    method: 'PATCH',
    path: 'identities',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: [],
    loadValidators: async () => (await import('./validators')).validatorsOf('save_identity'),
  }

export type SignaturesOutputSignature = {
  name: string
  signature_name: string
  html_body: string | null
  identities: Array<string>
}

export type SignaturesInput = Record<string, never>

export type SignaturesOutput = Array<SignaturesOutputSignature>

export type SignaturesError = never

const operationSignatures: QueryRef<SignaturesInput, SignaturesOutput, SignaturesError> = {
  id: 'signatures',
  owner: 'mail',
  kind: 'query',
  publicName: 'signatures.list',
  method: 'GET',
  path: 'signatures',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('signatures'),
}

export type CreateSignatureInput = { signature_name: string; html_body: string | null }

export type CreateSignatureOutput = string

export type CreateSignatureError = never

const operationCreateSignature: MutationRef<
  CreateSignatureInput,
  CreateSignatureOutput,
  CreateSignatureError
> = {
  id: 'create_signature',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'signatures.create',
  method: 'POST',
  path: 'signatures',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('create_signature'),
}

export type UpdateSignatureInput = {
  signature_name: string
  html_body: string | null
  name: string
}

export type UpdateSignatureOutput = null

export type UpdateSignatureError = never

const operationUpdateSignature: MutationRef<
  UpdateSignatureInput,
  UpdateSignatureOutput,
  UpdateSignatureError
> = {
  id: 'update_signature',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'signatures.update',
  empty: true,
  method: 'PATCH',
  path: 'signatures',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_signature'),
}

export type DeleteSignatureInput = { name: string }

export type DeleteSignatureOutput = null

export type DeleteSignatureError = never

const operationDeleteSignature: MutationRef<
  DeleteSignatureInput,
  DeleteSignatureOutput,
  DeleteSignatureError
> = {
  id: 'delete_signature',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'signatures.delete',
  empty: true,
  method: 'DELETE',
  path: 'signatures',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_signature'),
}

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

export type InviteError = 'PermissionError' | 'DoesNotExistError'

const operationInvite: QueryRef<InviteInput, InviteOutput, InviteError> = {
  id: 'invite',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.invites.get',
  method: 'GET',
  path: 'admin/invites/{name}',
  prefix: '/api/suite/mail/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('invite'),
}

export type UpdateInviteInput = {
  name: string
  expires_at: string | null
  combined_cap_bytes: number | null
  account?: string
  is_admin?: boolean
}

export type UpdateInviteOutput = null

export type UpdateInviteError = 'BadRequest' | 'PermissionError' | 'DoesNotExistError'

const operationUpdateInvite: MutationRef<UpdateInviteInput, UpdateInviteOutput, UpdateInviteError> =
  {
    id: 'update_invite',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'admin.invites.update',
    empty: true,
    method: 'PATCH',
    path: 'admin/invites/{name}',
    prefix: '/api/suite/mail/',
    pathParams: ['name'],
    nodeParams: [],
    entity: null,
    errors: ['BadRequest', 'PermissionError', 'DoesNotExistError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('update_invite'),
  }

export type SendInviteInput = { name: string }

export type SendInviteOutput = null

export type SendInviteError = 'BadRequest' | 'PermissionError' | 'DoesNotExistError'

const operationSendInvite: MutationRef<SendInviteInput, SendInviteOutput, SendInviteError> = {
  id: 'send_invite',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.invites.send',
  empty: true,
  method: 'POST',
  path: 'admin/invites/{name}/send',
  prefix: '/api/suite/mail/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('send_invite'),
}

export type ContactOutputBookMembership = {
  address_book: string
  address_book_id: string
  address_book_name: string | null
}

export type ContactOutputEmail = {
  address: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type ContactOutputPhone = {
  number: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type ContactOutputPostalAddress = {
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

export type ContactInput = { account: string; id: string }

export type ContactOutput = {
  id: string
  full_name: string | null
  kind: string | null
  emails: Array<ContactOutputEmail>
  name: string
  account: string
  uid: string | null
  name_breakup: string
  address_books: Array<ContactOutputBookMembership>
  phones: Array<ContactOutputPhone>
  addresses: Array<ContactOutputPostalAddress>
  created_at: string | null
  updated_at: string | null
  creation: string
  modified: string
}

export type ContactError = never

const operationContact: QueryRef<ContactInput, ContactOutput, ContactError> = {
  id: 'contact',
  owner: 'mail',
  kind: 'query',
  publicName: 'contacts.get',
  method: 'GET',
  path: 'contacts/card',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('contact'),
}

export type UpdateContactInputBookMembership = {
  address_book: string
  address_book_id: string
  address_book_name: string | null
}

export type UpdateContactInputCardChanges = {
  full_name?: string | null
  kind?: string | null
  emails?: Array<UpdateContactInputEmail>
  phones?: Array<UpdateContactInputPhone>
  addresses?: Array<UpdateContactInputPostalAddress>
  address_books?: Array<UpdateContactInputBookMembership>
}

export type UpdateContactInputEmail = {
  address: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type UpdateContactInputPhone = {
  number: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type UpdateContactInputPostalAddress = {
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

export type UpdateContactInput = {
  account: string
  id: string
  changes: UpdateContactInputCardChanges
}

export type UpdateContactOutput = null

export type UpdateContactError = never

const operationUpdateContact: MutationRef<
  UpdateContactInput,
  UpdateContactOutput,
  UpdateContactError
> = {
  id: 'update_contact',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'contacts.update',
  empty: true,
  method: 'PATCH',
  path: 'contacts/card',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_contact'),
}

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

export type BookError = never

const operationBook: QueryRef<BookInput, BookOutput, BookError> = {
  id: 'book',
  owner: 'mail',
  kind: 'query',
  publicName: 'addressBooks.get',
  method: 'GET',
  path: 'address-books/book',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('book'),
}

export type UpdateBookInputBookChanges = {
  _name?: string
  description?: string | null
  sort_order?: number
  default?: boolean | (0 | 1)
  subscribed?: boolean | (0 | 1)
}

export type UpdateBookInput = { account: string; id: string; changes: UpdateBookInputBookChanges }

export type UpdateBookOutput = null

export type UpdateBookError = never

const operationUpdateBook: MutationRef<UpdateBookInput, UpdateBookOutput, UpdateBookError> = {
  id: 'update_book',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'addressBooks.update',
  empty: true,
  method: 'PATCH',
  path: 'address-books/book',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_book'),
}

export type NotificationPictureInput = { token: string }

export type NotificationPictureOutput = Blob

export type NotificationPictureError = 'DoesNotExistError' | 'RateLimitExceededError'

const operationNotificationPicture: QueryRef<
  NotificationPictureInput,
  NotificationPictureOutput,
  NotificationPictureError
> = {
  id: 'notification_picture',
  owner: 'mail',
  kind: 'query',
  publicName: 'push.picture',
  bytes: true,
  method: 'GET',
  path: 'notification-pictures/{token}',
  prefix: '/api/suite/mail/',
  pathParams: ['token'],
  nodeParams: [],
  entity: null,
  errors: ['DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('notification_picture'),
}

export type GetUserInfoOutputUserAccount = {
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

export type GetUserInfoOutputUserInfo = {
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
  accounts: Array<GetUserInfoOutputUserAccount>
}

export type GetUserInfoInput = Record<string, never>

export type GetUserInfoOutput = GetUserInfoOutputUserInfo | null

export type GetUserInfoError = 'PermissionError' | 'AuthenticationError'

const operationGetUserInfo: QueryRef<GetUserInfoInput, GetUserInfoOutput, GetUserInfoError> = {
  id: 'get_user_info',
  owner: 'mail',
  kind: 'query',
  publicName: 'account.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.get_user_info',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_user_info'),
}

export type GetAllInboxUnreadCountInput = Record<string, never>

export type GetAllInboxUnreadCountOutput = number

export type GetAllInboxUnreadCountError = 'PermissionError' | 'AuthenticationError'

const operationGetAllInboxUnreadCount: QueryRef<
  GetAllInboxUnreadCountInput,
  GetAllInboxUnreadCountOutput,
  GetAllInboxUnreadCountError
> = {
  id: 'get_all_inbox_unread_count',
  owner: 'mail',
  kind: 'query',
  publicName: 'inbox.unreadCount',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_all_inbox_unread_count',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_all_inbox_unread_count'),
}

export type GetUnifiedFoldersOutputUnifiedFolder = {
  slug: string
  name: string
  role: string | null
  unread_threads: number
  unread_by_account: { [key: string]: number }
  accounts: Array<string>
  icon: string | null
  color: ('Gray' | 'Blue' | 'Green' | 'Amber' | 'Red' | 'Purple') | null
}

export type GetUnifiedFoldersInput = Record<string, never>

export type GetUnifiedFoldersOutput = Array<GetUnifiedFoldersOutputUnifiedFolder>

export type GetUnifiedFoldersError = 'PermissionError' | 'AuthenticationError'

const operationGetUnifiedFolders: QueryRef<
  GetUnifiedFoldersInput,
  GetUnifiedFoldersOutput,
  GetUnifiedFoldersError
> = {
  id: 'get_unified_folders',
  owner: 'mail',
  kind: 'query',
  publicName: 'unified.folders',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_unified_folders',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_unified_folders'),
}

export type GetMailboxesOutputAutomationRules = {
  emails_from: string
  subject_contains: string
  match_if: 'any' | 'all'
  mark_as_read: boolean
  add_star: boolean
}

export type GetMailboxesOutputMailbox = {
  name: string
  id: string
  _name: string
  role:
    ('inbox' | 'sent' | 'drafts' | 'trash' | 'junk' | 'archive' | 'important' | 'snoozed') | null
  total_emails: number
  total_threads: number
  unread_threads: number
  slug: string | null
  subscribed: boolean
  icon?: string | null
  color?: ('Gray' | 'Blue' | 'Green' | 'Amber' | 'Red' | 'Purple') | null
  disable_push_notification?: 0 | 1
  automation_rules?: GetMailboxesOutputAutomationRules | null
}

export type GetMailboxesInput = { account: string }

export type GetMailboxesOutput = Array<GetMailboxesOutputMailbox>

export type GetMailboxesError = 'PermissionError' | 'AuthenticationError'

const operationGetMailboxes: QueryRef<GetMailboxesInput, GetMailboxesOutput, GetMailboxesError> = {
  id: 'get_mailboxes',
  owner: 'mail',
  kind: 'query',
  publicName: 'mailboxes.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_mailboxes',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_mailboxes'),
}

export type GetIdentitiesOutputAddress = { display_name: string | null; email: string }

export type GetIdentitiesOutputIdentity = {
  name: string
  account: string
  id: string
  _name: string
  email: string
  bcc: Array<GetIdentitiesOutputAddress>
  reply_to: Array<GetIdentitiesOutputAddress>
  html_signature: string
  text_signature: string
  may_delete: 0 | 1
  owner: string
  modified_by: string
  creation: string
  modified: string
}

export type GetIdentitiesInput = { account: string }

export type GetIdentitiesOutput = Array<GetIdentitiesOutputIdentity>

export type GetIdentitiesError = 'PermissionError' | 'AuthenticationError'

const operationGetIdentities: QueryRef<
  GetIdentitiesInput,
  GetIdentitiesOutput,
  GetIdentitiesError
> = {
  id: 'get_identities',
  owner: 'mail',
  kind: 'query',
  publicName: 'identities.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.get_identities',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_identities'),
}

export type GetParticipantIdentitiesOutputParticipantIdentity = {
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

export type GetParticipantIdentitiesInput = { account: string }

export type GetParticipantIdentitiesOutput =
  Array<GetParticipantIdentitiesOutputParticipantIdentity>

export type GetParticipantIdentitiesError = 'PermissionError' | 'AuthenticationError'

const operationGetParticipantIdentities: QueryRef<
  GetParticipantIdentitiesInput,
  GetParticipantIdentitiesOutput,
  GetParticipantIdentitiesError
> = {
  id: 'get_participant_identities',
  owner: 'mail',
  kind: 'query',
  publicName: 'participantIdentities.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.get_participant_identities',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_participant_identities'),
}

export type GetAddressBooksOutputAddressBook = {
  name: string
  id: string
  _name: string
  default: 0 | 1
}

export type GetAddressBooksInput = { account: string }

export type GetAddressBooksOutput = Array<GetAddressBooksOutputAddressBook>

export type GetAddressBooksError = 'PermissionError' | 'AuthenticationError'

const operationGetAddressBooks: QueryRef<
  GetAddressBooksInput,
  GetAddressBooksOutput,
  GetAddressBooksError
> = {
  id: 'get_address_books',
  owner: 'mail',
  kind: 'query',
  publicName: 'addressBooks.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.contacts.get_address_books',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_address_books'),
}

export type GetScreenedAddressesOutputScreenedAddress = {
  email: string
  action: 'Spam' | 'Accepted'
  creation: string
  modified: string
}

export type GetScreenedAddressesInput = { account: string }

export type GetScreenedAddressesOutput = Array<GetScreenedAddressesOutputScreenedAddress>

export type GetScreenedAddressesError = 'PermissionError' | 'AuthenticationError'

const operationGetScreenedAddresses: QueryRef<
  GetScreenedAddressesInput,
  GetScreenedAddressesOutput,
  GetScreenedAddressesError
> = {
  id: 'get_screened_addresses',
  owner: 'mail',
  kind: 'query',
  publicName: 'screening.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_screened_addresses',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_screened_addresses'),
}

export type GetGlobalScreenedAddressesOutputScreenedAddress = {
  email: string
  action: 'Spam' | 'Accepted'
  creation: string
  modified: string
}

export type GetGlobalScreenedAddressesInput = Record<string, never>

export type GetGlobalScreenedAddressesOutput =
  Array<GetGlobalScreenedAddressesOutputScreenedAddress>

export type GetGlobalScreenedAddressesError = 'PermissionError' | 'AuthenticationError'

const operationGetGlobalScreenedAddresses: QueryRef<
  GetGlobalScreenedAddressesInput,
  GetGlobalScreenedAddressesOutput,
  GetGlobalScreenedAddressesError
> = {
  id: 'get_global_screened_addresses',
  owner: 'mail',
  kind: 'query',
  publicName: 'screening.global',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_global_screened_addresses',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_global_screened_addresses'),
}

export type GetSieveScriptsOutputSieveScript = {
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

export type GetSieveScriptsInput = { account: string }

export type GetSieveScriptsOutput = Array<GetSieveScriptsOutputSieveScript>

export type GetSieveScriptsError = 'PermissionError' | 'AuthenticationError'

const operationGetSieveScripts: QueryRef<
  GetSieveScriptsInput,
  GetSieveScriptsOutput,
  GetSieveScriptsError
> = {
  id: 'get_sieve_scripts',
  owner: 'mail',
  kind: 'query',
  publicName: 'sieve.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.sieve.get_sieve_scripts',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_sieve_scripts'),
}

export type GetDomainsOutputDomainRow = {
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

export type GetDomainsInput = {
  start?: number
  page_length?: number
  txt?: string | null
  status?: ('Active' | 'Pending Verification' | 'Disabled') | null
}

export type GetDomainsOutput = { items: Array<GetDomainsOutputDomainRow>; total: number }

export type GetDomainsError = 'PermissionError' | 'ValidationError'

const operationGetDomains: PageRef<
  GetDomainsInput,
  GetDomainsOutputDomainRow,
  GetDomainsError,
  GetDomainsOutput
> = {
  id: 'get_domains',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.domains.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_domains',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_domains'),
}

export type GetMembersOutputMemberRow = {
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

export type GetMembersInput = {
  start?: number
  page_length?: number
  search?: string | null
  is_admin?: boolean | null
  is_enabled?: boolean | null
}

export type GetMembersOutput = { items: Array<GetMembersOutputMemberRow>; total: number }

export type GetMembersError = 'PermissionError' | 'ValidationError'

const operationGetMembers: PageRef<
  GetMembersInput,
  GetMembersOutputMemberRow,
  GetMembersError,
  GetMembersOutput
> = {
  id: 'get_members',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.members.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_members',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_members'),
}

export type GetAccountRequestsOutputInviteRow = {
  name: string
  account: string
  is_admin: 0 | 1
  backup_email: string | null
  invited_by: string
  is_verified: 0 | 1
  status: 'Pending' | 'Accepted' | 'Expired' | 'Setup failed'
}

export type GetAccountRequestsInput = {
  start?: number
  page_length?: number
  search?: string | null
  status?: 'All' | 'Pending' | 'Accepted' | 'Expired' | 'Setup failed'
}

export type GetAccountRequestsOutput = {
  items: Array<GetAccountRequestsOutputInviteRow>
  total: number
}

export type GetAccountRequestsError = 'PermissionError' | 'ValidationError'

const operationGetAccountRequests: PageRef<
  GetAccountRequestsInput,
  GetAccountRequestsOutputInviteRow,
  GetAccountRequestsError,
  GetAccountRequestsOutput
> = {
  id: 'get_account_requests',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.invites.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_account_requests',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_account_requests'),
}

export type GetGroupsOutputGroupRow = {
  id: string
  name: string
  email: string
  description: string | null
  disable_receiving: boolean
  quota_gb: number
  used_bytes: number | null
  created_at: string | null
}

export type GetGroupsInput = { start?: number; page_length?: number; search?: string | null }

export type GetGroupsOutput = { items: Array<GetGroupsOutputGroupRow>; total: number }

export type GetGroupsError = 'PermissionError' | 'ValidationError'

const operationGetGroups: PageRef<
  GetGroupsInput,
  GetGroupsOutputGroupRow,
  GetGroupsError,
  GetGroupsOutput
> = {
  id: 'get_groups',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.groups.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_groups',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_groups'),
}

export type GetMailingListsOutputMailingListRow = {
  id: string
  name: string
  email: string
  description: string | null
  recipient_count: number
}

export type GetMailingListsInput = { start?: number; page_length?: number; search?: string | null }

export type GetMailingListsOutput = {
  items: Array<GetMailingListsOutputMailingListRow>
  total: number
}

export type GetMailingListsError = 'PermissionError' | 'ValidationError'

const operationGetMailingLists: PageRef<
  GetMailingListsInput,
  GetMailingListsOutputMailingListRow,
  GetMailingListsError,
  GetMailingListsOutput
> = {
  id: 'get_mailing_lists',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.mailingLists.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_mailing_lists',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_mailing_lists'),
}

export type GetMailingListRecipientsOutputRecipientRow = { email: string; enabled: boolean }

export type GetMailingListRecipientsInput = {
  start?: number
  page_length?: number
  search?: string | null
  list_id: string
}

export type GetMailingListRecipientsOutput = {
  items: Array<GetMailingListRecipientsOutputRecipientRow>
  total: number
}

export type GetMailingListRecipientsError = 'PermissionError' | 'ValidationError'

const operationGetMailingListRecipients: PageRef<
  GetMailingListRecipientsInput,
  GetMailingListRecipientsOutputRecipientRow,
  GetMailingListRecipientsError,
  GetMailingListRecipientsOutput
> = {
  id: 'get_mailing_list_recipients',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.recipients.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_mailing_list_recipients',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_mailing_list_recipients'),
}

export type GetDmarcReportsOutputDmarcPolicy = {
  domain?: string
  testing_mode?: boolean
  adkim?: string | null
  aspf?: string | null
  p?: string | null
  sp?: string | null
  pct?: number
  fo?: string
}

export type GetDmarcReportsOutputDmarcRow = {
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
  policy: GetDmarcReportsOutputDmarcPolicy
  errors: string | null
  pass_rate: number | null
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
}

export type GetDmarcReportsInput = {
  start?: number
  page_length?: number
  txt?: string | null
  domain_id?: string | null
  days?: number
}

export type GetDmarcReportsOutput = { items: Array<GetDmarcReportsOutputDmarcRow>; total: number }

export type GetDmarcReportsError = 'PermissionError' | 'ValidationError'

const operationGetDmarcReports: PageRef<
  GetDmarcReportsInput,
  GetDmarcReportsOutputDmarcRow,
  GetDmarcReportsError,
  GetDmarcReportsOutput
> = {
  id: 'get_dmarc_reports',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.dmarc.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_dmarc_reports',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_dmarc_reports'),
}

export type GetTlsReportsOutputTlsRow = {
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

export type GetTlsReportsInput = {
  start?: number
  page_length?: number
  txt?: string | null
  domain_id?: string | null
  days?: number
}

export type GetTlsReportsOutput = { items: Array<GetTlsReportsOutputTlsRow>; total: number }

export type GetTlsReportsError = 'PermissionError' | 'ValidationError'

const operationGetTlsReports: PageRef<
  GetTlsReportsInput,
  GetTlsReportsOutputTlsRow,
  GetTlsReportsError,
  GetTlsReportsOutput
> = {
  id: 'get_tls_reports',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.tls.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'items', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_tls_reports',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_tls_reports'),
}

export type ScreenEmailAddressesInput = {
  account: string
  emails: Array<string>
  action?: 'Spam' | 'Accepted'
  override?: boolean
}

export type ScreenEmailAddressesOutput = null

export type ScreenEmailAddressesError = 'PermissionError' | 'ValidationError'

const operationScreenEmailAddresses: MutationRef<
  ScreenEmailAddressesInput,
  ScreenEmailAddressesOutput,
  ScreenEmailAddressesError
> = {
  id: 'screen_email_addresses',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'screening.set',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.screen_email_addresses',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('screen_email_addresses'),
}

export type AttachDriveFilesOutputAttachedFile = {
  name: string
  file_name: string
  file_url: string
  file_size: number
}

export type AttachDriveFilesInput = { nodes: Array<string> }

export type AttachDriveFilesOutput = Array<AttachDriveFilesOutputAttachedFile>

export type AttachDriveFilesError = 'PermissionError' | 'ValidationError'

const operationAttachDriveFiles: MutationRef<
  AttachDriveFilesInput,
  AttachDriveFilesOutput,
  AttachDriveFilesError
> = {
  id: 'attach_drive_files',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'attachments.fromDrive',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.attach_drive_files',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('attach_drive_files'),
}

export type SyncChangesInput = Record<string, never>

export type SyncChangesOutput = { new_mail_in: Array<string>; changed: boolean; failed: boolean }

export type SyncChangesError = 'PermissionError' | 'AuthenticationError'

const operationSyncChanges: MutationRef<SyncChangesInput, SyncChangesOutput, SyncChangesError> = {
  id: 'sync_changes',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'changes.sync',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.sync_changes',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('sync_changes'),
}

export type UnscreenEmailAddressesInput = { account: string; emails: Array<string> }

export type UnscreenEmailAddressesOutput = null

export type UnscreenEmailAddressesError = 'PermissionError' | 'ValidationError'

const operationUnscreenEmailAddresses: MutationRef<
  UnscreenEmailAddressesInput,
  UnscreenEmailAddressesOutput,
  UnscreenEmailAddressesError
> = {
  id: 'unscreen_email_addresses',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'screening.remove',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.unscreen_email_addresses',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('unscreen_email_addresses'),
}

export type GetCalendarClientConfigInput = Record<string, never>

export type GetCalendarClientConfigOutput = {
  server_url?: string
  calendar_url?: string
  username?: string
}

export type GetCalendarClientConfigError = 'PermissionError'

const operationGetCalendarClientConfig: QueryRef<
  GetCalendarClientConfigInput,
  GetCalendarClientConfigOutput,
  GetCalendarClientConfigError
> = {
  id: 'get_calendar_client_config',
  owner: 'mail',
  kind: 'query',
  publicName: 'calendar.clientConfig',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.get_calendar_client_config',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_calendar_client_config'),
}

export type GetRecentThreadsFromOutputRecentThread = {
  thread_id: string
  subject: string | null
  received_at: string
  mailboxes: Array<GetRecentThreadsFromOutputRecentThreadMailbox>
}

export type GetRecentThreadsFromOutputRecentThreadMailbox = { mailbox_id: string }

export type GetRecentThreadsFromInput = { account: string; email: string; limit?: number }

export type GetRecentThreadsFromOutput = Array<GetRecentThreadsFromOutputRecentThread>

export type GetRecentThreadsFromError = 'PermissionError'

const operationGetRecentThreadsFrom: QueryRef<
  GetRecentThreadsFromInput,
  GetRecentThreadsFromOutput,
  GetRecentThreadsFromError
> = {
  id: 'get_recent_threads_from',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.recentFrom',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_recent_threads_from',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_recent_threads_from'),
}

export type GetEmailSuggestionsOutputEmailSuggestion = {
  name: string | null
  email: string
  user_image?: string | null
}

export type GetEmailSuggestionsInput = { account: string; text: string; limit?: number }

export type GetEmailSuggestionsOutput = Array<GetEmailSuggestionsOutputEmailSuggestion>

export type GetEmailSuggestionsError = 'PermissionError'

const operationGetEmailSuggestions: QueryRef<
  GetEmailSuggestionsInput,
  GetEmailSuggestionsOutput,
  GetEmailSuggestionsError
> = {
  id: 'get_email_suggestions',
  owner: 'mail',
  kind: 'query',
  publicName: 'contacts.suggest',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_email_suggestions',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_email_suggestions'),
}

export type AddParticipantIdentityInput = {
  account: string
  name: string
  email: string
  default?: boolean
}

export type AddParticipantIdentityOutput = string

export type AddParticipantIdentityError = 'PermissionError' | 'ValidationError'

const operationAddParticipantIdentity: MutationRef<
  AddParticipantIdentityInput,
  AddParticipantIdentityOutput,
  AddParticipantIdentityError
> = {
  id: 'add_participant_identity',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'participantIdentities.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.participant_identity.participant_identity.add_participant_identity',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('add_participant_identity'),
}

export type UpdateParticipantIdentityInput = {
  account: string
  name: string
  email: string
  default?: boolean
  id: string
}

export type UpdateParticipantIdentityOutput = null

export type UpdateParticipantIdentityError = 'PermissionError' | 'ValidationError'

const operationUpdateParticipantIdentity: MutationRef<
  UpdateParticipantIdentityInput,
  UpdateParticipantIdentityOutput,
  UpdateParticipantIdentityError
> = {
  id: 'update_participant_identity',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'participantIdentities.update',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.participant_identity.participant_identity.update_participant_identity',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('update_participant_identity'),
}

export type DeleteParticipantIdentitiesInput = { names: Array<string> }

export type DeleteParticipantIdentitiesOutput = null

export type DeleteParticipantIdentitiesError = 'PermissionError' | 'ValidationError'

const operationDeleteParticipantIdentities: MutationRef<
  DeleteParticipantIdentitiesInput,
  DeleteParticipantIdentitiesOutput,
  DeleteParticipantIdentitiesError
> = {
  id: 'delete_participant_identities',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'participantIdentities.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.participant_identity.participant_identity.bulk_delete',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('delete_participant_identities'),
}

export type GetBrandingInput = Record<string, never>

export type GetBrandingOutput = {
  brand_name: string | null
  brand_html: string | null
  favicon: string | null
}

export type GetBrandingError = 'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationGetBranding: QueryRef<GetBrandingInput, GetBrandingOutput, GetBrandingError> = {
  id: 'get_branding',
  owner: 'mail',
  kind: 'query',
  publicName: 'public.branding',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.get_branding',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_branding'),
}

export type GetSignupSettingsInput = Record<string, never>

export type GetSignupSettingsOutput = { allow_signup: 0 | 1; has_mail_directory: boolean }

export type GetSignupSettingsError = 'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationGetSignupSettings: QueryRef<
  GetSignupSettingsInput,
  GetSignupSettingsOutput,
  GetSignupSettingsError
> = {
  id: 'get_signup_settings',
  owner: 'mail',
  kind: 'query',
  publicName: 'public.signupSettings',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.get_signup_settings',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_signup_settings'),
}

export type GetSignupDomainsInput = Record<string, never>

export type GetSignupDomainsOutput = Array<string>

export type GetSignupDomainsError = 'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationGetSignupDomains: QueryRef<
  GetSignupDomainsInput,
  GetSignupDomainsOutput,
  GetSignupDomainsError
> = {
  id: 'get_signup_domains',
  owner: 'mail',
  kind: 'query',
  publicName: 'public.signupDomains',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.get_signup_domains',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_signup_domains'),
}

export type ValidateEmailAssignedInput = { email: string }

export type ValidateEmailAssignedOutput = null

export type ValidateEmailAssignedError =
  'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationValidateEmailAssigned: QueryRef<
  ValidateEmailAssignedInput,
  ValidateEmailAssignedOutput,
  ValidateEmailAssignedError
> = {
  id: 'validate_email_assigned',
  owner: 'mail',
  kind: 'query',
  publicName: 'public.checkEmail',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.validate_email_assigned',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('validate_email_assigned'),
}

export type SignupInput = { username: string; domain: string; email: string }

export type SignupOutput = string

export type SignupError = 'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationSignup: MutationRef<SignupInput, SignupOutput, SignupError> = {
  id: 'signup',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'public.signup',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.signup',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('signup'),
}

export type ResendOtpInput = { account_request: string }

export type ResendOtpOutput = null

export type ResendOtpError = 'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationResendOtp: MutationRef<ResendOtpInput, ResendOtpOutput, ResendOtpError> = {
  id: 'resend_otp',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'public.resendCode',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.resend_otp',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('resend_otp'),
}

export type VerifyOtpInput = { account_request: string; otp: string }

export type VerifyOtpOutput = string

export type VerifyOtpError = 'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationVerifyOtp: MutationRef<VerifyOtpInput, VerifyOtpOutput, VerifyOtpError> = {
  id: 'verify_otp',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'public.verifyCode',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.verify_otp',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('verify_otp'),
}

export type SendResetPasswordLinkInput = { user: string }

export type SendResetPasswordLinkOutput = null

export type SendResetPasswordLinkError =
  'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationSendResetPasswordLink: MutationRef<
  SendResetPasswordLinkInput,
  SendResetPasswordLinkOutput,
  SendResetPasswordLinkError
> = {
  id: 'send_reset_password_link',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'public.sendResetLink',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.send_reset_password_link',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('send_reset_password_link'),
}

export type GetUserForResetPasswordKeyInput = { key: string }

export type GetUserForResetPasswordKeyOutput = string | null

export type GetUserForResetPasswordKeyError =
  'PermissionError' | 'AuthenticationError' | 'ValidationError'

const operationGetUserForResetPasswordKey: QueryRef<
  GetUserForResetPasswordKeyInput,
  GetUserForResetPasswordKeyOutput,
  GetUserForResetPasswordKeyError
> = {
  id: 'get_user_for_reset_password_key',
  owner: 'mail',
  kind: 'query',
  publicName: 'public.resetAccount',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.get_user_for_reset_password_key',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'AuthenticationError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_user_for_reset_password_key'),
}

export type FetchAttachmentInput = { account: string; blob_id: string }

export type FetchAttachmentOutput = Blob

export type FetchAttachmentError = 'PermissionError' | 'ValidationError'

const operationFetchAttachment: QueryRef<
  FetchAttachmentInput,
  FetchAttachmentOutput,
  FetchAttachmentError
> = {
  id: 'fetch_attachment',
  owner: 'mail',
  kind: 'query',
  publicName: 'attachments.download',
  bytes: true,
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.fetch_attachment',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('fetch_attachment'),
}

export type FetchAttachmentsAsZipInputZipAttachment = { blob_id: string; filename?: string | null }

export type FetchAttachmentsAsZipInput = {
  account: string
  attachments: Array<FetchAttachmentsAsZipInputZipAttachment>
}

export type FetchAttachmentsAsZipOutput = Blob

export type FetchAttachmentsAsZipError = 'PermissionError' | 'ValidationError'

const operationFetchAttachmentsAsZip: QueryRef<
  FetchAttachmentsAsZipInput,
  FetchAttachmentsAsZipOutput,
  FetchAttachmentsAsZipError
> = {
  id: 'fetch_attachments_as_zip',
  owner: 'mail',
  kind: 'query',
  publicName: 'attachments.zip',
  bytes: true,
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.fetch_attachments_as_zip',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('fetch_attachments_as_zip'),
}

export type GetMailClientConfigOutputMailClientConfig = {
  protocol: string
  hostname: string
  port: number
  connection_security: string
}

export type GetMailClientConfigInput = Record<string, never>

export type GetMailClientConfigOutput = Array<GetMailClientConfigOutputMailClientConfig>

export type GetMailClientConfigError = 'PermissionError' | 'ValidationError'

const operationGetMailClientConfig: QueryRef<
  GetMailClientConfigInput,
  GetMailClientConfigOutput,
  GetMailClientConfigError
> = {
  id: 'get_mail_client_config',
  owner: 'mail',
  kind: 'query',
  publicName: 'settings.clientConfig',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.get_mail_client_config',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_mail_client_config'),
}

export type GetQuotaInput = { account: string }

export type GetQuotaOutput = { disk_quota: number; used_quota: number; used_percentage: number }

export type GetQuotaError = 'PermissionError' | 'ValidationError'

const operationGetQuota: QueryRef<GetQuotaInput, GetQuotaOutput, GetQuotaError> = {
  id: 'get_quota',
  owner: 'mail',
  kind: 'query',
  publicName: 'settings.quota',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.account.get_quota',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_quota'),
}

export type SetSignatureInput = { identity: string; signature: string }

export type SetSignatureOutput = null

export type SetSignatureError = 'PermissionError' | 'ValidationError'

const operationSetSignature: MutationRef<SetSignatureInput, SetSignatureOutput, SetSignatureError> =
  {
    id: 'set_signature',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'identities.setSignature',
    empty: true,
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.mail.api.account.set_signature',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('set_signature'),
  }

export type CreateMailboxInputAutomationRules = {
  emails_from: string
  subject_contains: string
  match_if: 'any' | 'all'
  mark_as_read: boolean | (0 | 1)
  add_star: boolean | (0 | 1)
}

export type CreateMailboxInput = {
  account: string
  name: string
  parent?: string | null
  icon?: string | null
  color?: string | null
  disable_push_notification?: boolean
  automation_rules?: CreateMailboxInputAutomationRules | null
}

export type CreateMailboxOutput = string

export type CreateMailboxError = 'PermissionError' | 'ValidationError'

const operationCreateMailbox: MutationRef<
  CreateMailboxInput,
  CreateMailboxOutput,
  CreateMailboxError
> = {
  id: 'create_mailbox',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'mailboxes.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.create_mailbox',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('create_mailbox'),
}

export type UpdateMailboxInputAutomationRules = {
  emails_from: string
  subject_contains: string
  match_if: 'any' | 'all'
  mark_as_read: boolean | (0 | 1)
  add_star: boolean | (0 | 1)
}

export type UpdateMailboxInput = {
  account: string
  name: string
  parent?: string | null
  icon?: string | null
  color?: string | null
  disable_push_notification?: boolean
  automation_rules?: UpdateMailboxInputAutomationRules | null
  id: string
  old_name: string
  role?: string | null
}

export type UpdateMailboxOutput = null

export type UpdateMailboxError = 'PermissionError' | 'ValidationError'

const operationUpdateMailbox: MutationRef<
  UpdateMailboxInput,
  UpdateMailboxOutput,
  UpdateMailboxError
> = {
  id: 'update_mailbox',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'mailboxes.update',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.update_mailbox',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_mailbox'),
}

export type DeleteMailboxInput = { account: string; id: string; name: string }

export type DeleteMailboxOutput = null

export type DeleteMailboxError = 'PermissionError' | 'ValidationError'

const operationDeleteMailbox: MutationRef<
  DeleteMailboxInput,
  DeleteMailboxOutput,
  DeleteMailboxError
> = {
  id: 'delete_mailbox',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'mailboxes.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.delete_mailbox',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_mailbox'),
}

export type ScreenEmailAddressInput = {
  account: string
  email: string
  action?: 'Spam' | 'Accepted'
}

export type ScreenEmailAddressOutput = null

export type ScreenEmailAddressError = 'PermissionError' | 'ValidationError'

const operationScreenEmailAddress: MutationRef<
  ScreenEmailAddressInput,
  ScreenEmailAddressOutput,
  ScreenEmailAddressError
> = {
  id: 'screen_email_address',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'screening.setAddress',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.screen_email_address',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('screen_email_address'),
}

export type CreateSieveScriptInput = {
  account: string
  _name: string
  content: string
  active: boolean
}

export type CreateSieveScriptOutput = null

export type CreateSieveScriptError = 'PermissionError' | 'ValidationError'

const operationCreateSieveScript: MutationRef<
  CreateSieveScriptInput,
  CreateSieveScriptOutput,
  CreateSieveScriptError
> = {
  id: 'create_sieve_script',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'sieve.create',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.sieve.create_sieve_script',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('create_sieve_script'),
}

export type UpdateSieveScriptInput = {
  account: string
  _name: string
  content: string
  active: boolean
  id: string
}

export type UpdateSieveScriptOutput = null

export type UpdateSieveScriptError = 'PermissionError' | 'ValidationError'

const operationUpdateSieveScript: MutationRef<
  UpdateSieveScriptInput,
  UpdateSieveScriptOutput,
  UpdateSieveScriptError
> = {
  id: 'update_sieve_script',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'sieve.update',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.sieve.update_sieve_script',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_sieve_script'),
}

export type DeleteSieveScriptInput = { account: string; id: string }

export type DeleteSieveScriptOutput = null

export type DeleteSieveScriptError = 'PermissionError' | 'ValidationError'

const operationDeleteSieveScript: MutationRef<
  DeleteSieveScriptInput,
  DeleteSieveScriptOutput,
  DeleteSieveScriptError
> = {
  id: 'delete_sieve_script',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'sieve.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.sieve.delete_sieve_script',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_sieve_script'),
}

export type CreateAutomationScriptInput = { account: string; active?: boolean }

export type CreateAutomationScriptOutput = null

export type CreateAutomationScriptError = 'PermissionError' | 'ValidationError'

const operationCreateAutomationScript: MutationRef<
  CreateAutomationScriptInput,
  CreateAutomationScriptOutput,
  CreateAutomationScriptError
> = {
  id: 'create_automation_script',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'sieve.createAutomation',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.sieve.create_automation_script',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('create_automation_script'),
}

export type RebuildAutomationScriptForAccountInput = { account: string }

export type RebuildAutomationScriptForAccountOutput = null

export type RebuildAutomationScriptForAccountError = 'PermissionError' | 'ValidationError'

const operationRebuildAutomationScriptForAccount: MutationRef<
  RebuildAutomationScriptForAccountInput,
  RebuildAutomationScriptForAccountOutput,
  RebuildAutomationScriptForAccountError
> = {
  id: 'rebuild_automation_script_for_account',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'sieve.rebuildAutomation',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.sieve.rebuild_automation_script_for_account',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('rebuild_automation_script_for_account'),
}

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

export type GetVacationResponseError = 'PermissionError' | 'ValidationError'

const operationGetVacationResponse: QueryRef<
  GetVacationResponseInput,
  GetVacationResponseOutput,
  GetVacationResponseError
> = {
  id: 'get_vacation_response',
  owner: 'mail',
  kind: 'query',
  publicName: 'vacation.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.vacation_response.vacation_response.get_vacation_response',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_vacation_response'),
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

export type UpdateVacationResponseError = 'PermissionError' | 'ValidationError'

const operationUpdateVacationResponse: MutationRef<
  UpdateVacationResponseInput,
  UpdateVacationResponseOutput,
  UpdateVacationResponseError
> = {
  id: 'update_vacation_response',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'vacation.update',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.vacation_response.vacation_response.update_vacation_response',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('update_vacation_response'),
}

export type AddDomainInput = { name: string; description?: string | null }

export type AddDomainOutput = string

export type AddDomainError = 'PermissionError' | 'ValidationError'

const operationAddDomain: MutationRef<AddDomainInput, AddDomainOutput, AddDomainError> = {
  id: 'add_domain',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.domains.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_domain',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_domain'),
}

export type AddGroupInput = {
  name: string
  domain: string
  description?: string | null
  members?: Array<string> | null
  quota_gb?: number | null
  disable_receiving?: boolean
}

export type AddGroupOutput = string

export type AddGroupError = 'PermissionError' | 'ValidationError'

const operationAddGroup: MutationRef<AddGroupInput, AddGroupOutput, AddGroupError> = {
  id: 'add_group',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_group',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_group'),
}

export type AddGroupEmailInput = { group_id: string; email: string; description?: string | null }

export type AddGroupEmailOutput = null

export type AddGroupEmailError = 'PermissionError' | 'ValidationError'

const operationAddGroupEmail: MutationRef<
  AddGroupEmailInput,
  AddGroupEmailOutput,
  AddGroupEmailError
> = {
  id: 'add_group_email',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.addEmail',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_group_email',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_group_email'),
}

export type AddGroupMembersInput = { group_id: string; account_ids: Array<string> }

export type AddGroupMembersOutput = null

export type AddGroupMembersError = 'PermissionError' | 'ValidationError'

const operationAddGroupMembers: MutationRef<
  AddGroupMembersInput,
  AddGroupMembersOutput,
  AddGroupMembersError
> = {
  id: 'add_group_members',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.addMembers',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_group_members',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_group_members'),
}

export type AddMailingListInput = {
  name: string
  domain: string
  recipients?: Array<string> | null
  description?: string | null
}

export type AddMailingListOutput = string

export type AddMailingListError = 'PermissionError' | 'ValidationError'

const operationAddMailingList: MutationRef<
  AddMailingListInput,
  AddMailingListOutput,
  AddMailingListError
> = {
  id: 'add_mailing_list',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_mailing_list',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_mailing_list'),
}

export type AddMailingListEmailInput = {
  list_id: string
  email: string
  description?: string | null
}

export type AddMailingListEmailOutput = null

export type AddMailingListEmailError = 'PermissionError' | 'ValidationError'

const operationAddMailingListEmail: MutationRef<
  AddMailingListEmailInput,
  AddMailingListEmailOutput,
  AddMailingListEmailError
> = {
  id: 'add_mailing_list_email',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.addEmail',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_mailing_list_email',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_mailing_list_email'),
}

export type AddMailingListRecipientsInput = { list_id: string; recipients: Array<string> }

export type AddMailingListRecipientsOutput = null

export type AddMailingListRecipientsError = 'PermissionError' | 'ValidationError'

const operationAddMailingListRecipients: MutationRef<
  AddMailingListRecipientsInput,
  AddMailingListRecipientsOutput,
  AddMailingListRecipientsError
> = {
  id: 'add_mailing_list_recipients',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.addRecipients',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_mailing_list_recipients',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('add_mailing_list_recipients'),
}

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

export type AddMemberError = 'PermissionError' | 'ValidationError'

const operationAddMember: MutationRef<AddMemberInput, AddMemberOutput, AddMemberError> = {
  id: 'add_member',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_member',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_member'),
}

export type AddMemberEmailInput = { member_id: string; email: string; description?: string | null }

export type AddMemberEmailOutput = null

export type AddMemberEmailError = 'PermissionError' | 'ValidationError'

const operationAddMemberEmail: MutationRef<
  AddMemberEmailInput,
  AddMemberEmailOutput,
  AddMemberEmailError
> = {
  id: 'add_member_email',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.addEmail',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_member_email',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_member_email'),
}

export type AddMemberToGroupsInput = { member_id: string; group_ids: Array<string> }

export type AddMemberToGroupsOutput = null

export type AddMemberToGroupsError = 'PermissionError' | 'ValidationError'

const operationAddMemberToGroups: MutationRef<
  AddMemberToGroupsInput,
  AddMemberToGroupsOutput,
  AddMemberToGroupsError
> = {
  id: 'add_member_to_groups',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.addMemberToGroups',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_member_to_groups',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_member_to_groups'),
}

export type AddMemberToMailingListsInput = { member_id: string; list_ids: Array<string> }

export type AddMemberToMailingListsOutput = null

export type AddMemberToMailingListsError = 'PermissionError' | 'ValidationError'

const operationAddMemberToMailingLists: MutationRef<
  AddMemberToMailingListsInput,
  AddMemberToMailingListsOutput,
  AddMemberToMailingListsError
> = {
  id: 'add_member_to_mailing_lists',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.addMemberToMailingLists',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.add_member_to_mailing_lists',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('add_member_to_mailing_lists'),
}

export type ChangeMemberPasswordInput = { member_id: string; new_password: string }

export type ChangeMemberPasswordOutput = null

export type ChangeMemberPasswordError = 'PermissionError' | 'ValidationError'

const operationChangeMemberPassword: MutationRef<
  ChangeMemberPasswordInput,
  ChangeMemberPasswordOutput,
  ChangeMemberPasswordError
> = {
  id: 'change_member_password',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.changePassword',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.change_member_password',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('change_member_password'),
}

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

export type ConvertGroupToMemberError = 'PermissionError' | 'ValidationError'

const operationConvertGroupToMember: MutationRef<
  ConvertGroupToMemberInput,
  ConvertGroupToMemberOutput,
  ConvertGroupToMemberError
> = {
  id: 'convert_group_to_member',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.convertToAccount',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.convert_group_to_member',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('convert_group_to_member'),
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

export type ConvertMemberToGroupError = 'PermissionError' | 'ValidationError'

const operationConvertMemberToGroup: MutationRef<
  ConvertMemberToGroupInput,
  ConvertMemberToGroupOutput,
  ConvertMemberToGroupError
> = {
  id: 'convert_member_to_group',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.convertToGroup',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.convert_member_to_group',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('convert_member_to_group'),
}

export type DeleteAccountRequestsInput = { names: Array<string> }

export type DeleteAccountRequestsOutput = null

export type DeleteAccountRequestsError = 'PermissionError' | 'ValidationError'

const operationDeleteAccountRequests: MutationRef<
  DeleteAccountRequestsInput,
  DeleteAccountRequestsOutput,
  DeleteAccountRequestsError
> = {
  id: 'delete_account_requests',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.deleteAccountRequests',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.delete_account_requests',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('delete_account_requests'),
}

export type RemoveFailedCreationInput = { name: string }

export type RemoveFailedCreationOutput = null

export type RemoveFailedCreationError = 'PermissionError' | 'ValidationError'

const operationRemoveFailedCreation: MutationRef<
  RemoveFailedCreationInput,
  RemoveFailedCreationOutput,
  RemoveFailedCreationError
> = {
  id: 'remove_failed_creation',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.removeFailedCreation',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.remove_failed_creation',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('remove_failed_creation'),
}

export type RetryAccountCreationInput = { name: string }

export type RetryAccountCreationOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type RetryAccountCreationError = 'PermissionError' | 'ValidationError'

const operationRetryAccountCreation: MutationRef<
  RetryAccountCreationInput,
  RetryAccountCreationOutput,
  RetryAccountCreationError
> = {
  id: 'retry_account_creation',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.retryCreation',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.retry_account_creation',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('retry_account_creation'),
}

export type DeleteDomainInput = { domain_id: string }

export type DeleteDomainOutput = null

export type DeleteDomainError = 'PermissionError' | 'ValidationError'

const operationDeleteDomain: MutationRef<DeleteDomainInput, DeleteDomainOutput, DeleteDomainError> =
  {
    id: 'delete_domain',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'admin.domains.delete',
    empty: true,
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.mail.api.admin.delete_domain',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('delete_domain'),
  }

export type DeleteGroupsInput = { ids: Array<string> }

export type DeleteGroupsOutput = null

export type DeleteGroupsError = 'PermissionError' | 'ValidationError'

const operationDeleteGroups: MutationRef<DeleteGroupsInput, DeleteGroupsOutput, DeleteGroupsError> =
  {
    id: 'delete_groups',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'admin.groups.delete',
    empty: true,
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.mail.api.admin.delete_groups',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('delete_groups'),
  }

export type DeleteMailingListsInput = { ids: Array<string> }

export type DeleteMailingListsOutput = null

export type DeleteMailingListsError = 'PermissionError' | 'ValidationError'

const operationDeleteMailingLists: MutationRef<
  DeleteMailingListsInput,
  DeleteMailingListsOutput,
  DeleteMailingListsError
> = {
  id: 'delete_mailing_lists',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.delete_mailing_lists',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_mailing_lists'),
}

export type DeleteMembersInput = { names: Array<string>; confirmation?: string }

export type DeleteMembersOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type DeleteMembersError = 'PermissionError' | 'ValidationError'

const operationDeleteMembers: MutationRef<
  DeleteMembersInput,
  DeleteMembersOutput,
  DeleteMembersError
> = {
  id: 'delete_members',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.delete',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.delete_members',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_members'),
}

export type DisableMembersOutputMemberOutcome = {
  user: string
  success: boolean
  error: string | null
}

export type DisableMembersInput = { names: Array<string> }

export type DisableMembersOutput = Array<DisableMembersOutputMemberOutcome>

export type DisableMembersError = 'PermissionError' | 'ValidationError'

const operationDisableMembers: MutationRef<
  DisableMembersInput,
  DisableMembersOutput,
  DisableMembersError
> = {
  id: 'disable_members',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.disable',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.disable_members',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('disable_members'),
}

export type EnableMembersOutputMemberOutcome = {
  user: string
  success: boolean
  error: string | null
}

export type EnableMembersInput = { names: Array<string> }

export type EnableMembersOutput = Array<EnableMembersOutputMemberOutcome>

export type EnableMembersError = 'PermissionError' | 'ValidationError'

const operationEnableMembers: MutationRef<
  EnableMembersInput,
  EnableMembersOutput,
  EnableMembersError
> = {
  id: 'enable_members',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.enable',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.enable_members',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('enable_members'),
}

export type GetAccountOptionsOutputOption = { value: string; label: string }

export type GetAccountOptionsInput = Record<string, never>

export type GetAccountOptionsOutput = {
  locales: Array<GetAccountOptionsOutputOption>
  time_zones: Array<GetAccountOptionsOutputOption>
}

export type GetAccountOptionsError = 'PermissionError' | 'ValidationError'

const operationGetAccountOptions: QueryRef<
  GetAccountOptionsInput,
  GetAccountOptionsOutput,
  GetAccountOptionsError
> = {
  id: 'get_account_options',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.members.options',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_account_options',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_account_options'),
}

export type GetAccountsOutputAddressRef = { id: string; name: string; email: string }

export type GetAccountsInput = { search?: string | null; limit?: number }

export type GetAccountsOutput = Array<GetAccountsOutputAddressRef>

export type GetAccountsError = 'PermissionError' | 'ValidationError'

const operationGetAccounts: QueryRef<GetAccountsInput, GetAccountsOutput, GetAccountsError> = {
  id: 'get_accounts',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.members.accounts',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_accounts',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_accounts'),
}

export type GetDomainOutputDnsGroup = {
  key: string
  label: string
  description: string
  is_mandatory: boolean
}

export type GetDomainOutputDnsRecord = {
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
  dns_record_groups: Array<GetDomainOutputDnsGroup>
  dns_records: Array<GetDomainOutputDnsRecord>
}

export type GetDomainError = 'PermissionError' | 'ValidationError'

const operationGetDomain: QueryRef<GetDomainInput, GetDomainOutput, GetDomainError> = {
  id: 'get_domain',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.domains.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_domain',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_domain'),
}

export type GetDomainDnsCsvInput = { domain_id: string }

export type GetDomainDnsCsvOutput = string

export type GetDomainDnsCsvError = 'PermissionError' | 'ValidationError'

const operationGetDomainDnsCsv: QueryRef<
  GetDomainDnsCsvInput,
  GetDomainDnsCsvOutput,
  GetDomainDnsCsvError
> = {
  id: 'get_domain_dns_csv',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.domains.dnsCsv',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_domain_dns_csv',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_domain_dns_csv'),
}

export type GetDomainDnsJsonInput = { domain_id: string }

export type GetDomainDnsJsonOutput = string

export type GetDomainDnsJsonError = 'PermissionError' | 'ValidationError'

const operationGetDomainDnsJson: QueryRef<
  GetDomainDnsJsonInput,
  GetDomainDnsJsonOutput,
  GetDomainDnsJsonError
> = {
  id: 'get_domain_dns_json',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.domains.dnsJson',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_domain_dns_json',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_domain_dns_json'),
}

export type GetDomainDnsZoneInput = { domain_id: string }

export type GetDomainDnsZoneOutput = string

export type GetDomainDnsZoneError = 'PermissionError' | 'ValidationError'

const operationGetDomainDnsZone: QueryRef<
  GetDomainDnsZoneInput,
  GetDomainDnsZoneOutput,
  GetDomainDnsZoneError
> = {
  id: 'get_domain_dns_zone',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.domains.dnsZone',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_domain_dns_zone',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_domain_dns_zone'),
}

export type GetDomainOwnershipRecordOutputOwnershipRecord = {
  type: string
  host: string
  fqdn: string
  value: string
}

export type GetDomainOwnershipRecordInput = { name: string }

export type GetDomainOwnershipRecordOutput = {
  domain: string
  ownership_record: GetDomainOwnershipRecordOutputOwnershipRecord
}

export type GetDomainOwnershipRecordError = 'PermissionError' | 'ValidationError'

const operationGetDomainOwnershipRecord: QueryRef<
  GetDomainOwnershipRecordInput,
  GetDomainOwnershipRecordOutput,
  GetDomainOwnershipRecordError
> = {
  id: 'get_domain_ownership_record',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.domains.ownershipRecord',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_domain_ownership_record',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_domain_ownership_record'),
}

export type GetEnabledDomainsInput = Record<string, never>

export type GetEnabledDomainsOutput = Array<string>

export type GetEnabledDomainsError = 'PermissionError' | 'ValidationError'

const operationGetEnabledDomains: QueryRef<
  GetEnabledDomainsInput,
  GetEnabledDomainsOutput,
  GetEnabledDomainsError
> = {
  id: 'get_enabled_domains',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.domains.enabled',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_enabled_domains',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_enabled_domains'),
}

export type GetGroupOutputAddress = {
  email: string
  description: string | null
  is_primary: boolean
  enabled: boolean
}

export type GetGroupOutputGroupMember = {
  id: string
  name: string
  email: string
  user: string | null
}

export type GetGroupOutputQuota = {
  total: number
  used: number
  available: number
  used_percentage: number
  available_percentage: number
  unlimited: boolean
}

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
  email_addresses: Array<GetGroupOutputAddress>
  members: Array<GetGroupOutputGroupMember>
  quota: GetGroupOutputQuota
}

export type GetGroupError = 'PermissionError' | 'ValidationError'

const operationGetGroup: QueryRef<GetGroupInput, GetGroupOutput, GetGroupError> = {
  id: 'get_group',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.groups.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_group',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_group'),
}

export type GetMailingListOutputAddress = {
  email: string
  description: string | null
  is_primary: boolean
  enabled: boolean
}

export type GetMailingListOutputRecipientRow = { email: string; enabled: boolean }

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
  email_addresses: Array<GetMailingListOutputAddress>
  recipients: Array<string>
  recipient_rows: Array<GetMailingListOutputRecipientRow>
  recipient_total: number
}

export type GetMailingListError = 'PermissionError' | 'ValidationError'

const operationGetMailingList: QueryRef<
  GetMailingListInput,
  GetMailingListOutput,
  GetMailingListError
> = {
  id: 'get_mailing_list',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.mailingLists.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_mailing_list',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_mailing_list'),
}

export type GetMemberOutputAddress = {
  email: string
  description: string | null
  is_primary: boolean
  enabled: boolean
}

export type GetMemberOutputAddressRef = { id: string; name: string; email: string }

export type GetMemberOutputQuota = {
  total: number
  used: number
  available: number
  used_percentage: number
  available_percentage: number
  unlimited: boolean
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
  email_addresses: Array<GetMemberOutputAddress>
  groups: Array<GetMemberOutputAddressRef>
  mailing_lists: Array<GetMemberOutputAddressRef>
  quota: GetMemberOutputQuota
  locale: string | null
  time_zone: string | null
  disable_receiving: boolean
}

export type GetMemberError = 'PermissionError' | 'ValidationError'

const operationGetMember: QueryRef<GetMemberInput, GetMemberOutput, GetMemberError> = {
  id: 'get_member',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.members.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_member',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_member'),
}

export type RemoveGroupEmailInput = { group_id: string; email: string }

export type RemoveGroupEmailOutput = null

export type RemoveGroupEmailError = 'PermissionError' | 'ValidationError'

const operationRemoveGroupEmail: MutationRef<
  RemoveGroupEmailInput,
  RemoveGroupEmailOutput,
  RemoveGroupEmailError
> = {
  id: 'remove_group_email',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.removeEmail',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.remove_group_email',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('remove_group_email'),
}

export type RemoveGroupMemberInput = { group_id: string; account_id: string }

export type RemoveGroupMemberOutput = null

export type RemoveGroupMemberError = 'PermissionError' | 'ValidationError'

const operationRemoveGroupMember: MutationRef<
  RemoveGroupMemberInput,
  RemoveGroupMemberOutput,
  RemoveGroupMemberError
> = {
  id: 'remove_group_member',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.removeMember',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.remove_group_member',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('remove_group_member'),
}

export type RemoveMailingListEmailInput = { list_id: string; email: string }

export type RemoveMailingListEmailOutput = null

export type RemoveMailingListEmailError = 'PermissionError' | 'ValidationError'

const operationRemoveMailingListEmail: MutationRef<
  RemoveMailingListEmailInput,
  RemoveMailingListEmailOutput,
  RemoveMailingListEmailError
> = {
  id: 'remove_mailing_list_email',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.removeEmail',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.remove_mailing_list_email',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('remove_mailing_list_email'),
}

export type RemoveMailingListRecipientInput = { list_id: string; email: string }

export type RemoveMailingListRecipientOutput = null

export type RemoveMailingListRecipientError = 'PermissionError' | 'ValidationError'

const operationRemoveMailingListRecipient: MutationRef<
  RemoveMailingListRecipientInput,
  RemoveMailingListRecipientOutput,
  RemoveMailingListRecipientError
> = {
  id: 'remove_mailing_list_recipient',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.removeRecipient',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.remove_mailing_list_recipient',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('remove_mailing_list_recipient'),
}

export type RemoveMemberEmailInput = { member_id: string; email: string }

export type RemoveMemberEmailOutput = null

export type RemoveMemberEmailError = 'PermissionError' | 'ValidationError'

const operationRemoveMemberEmail: MutationRef<
  RemoveMemberEmailInput,
  RemoveMemberEmailOutput,
  RemoveMemberEmailError
> = {
  id: 'remove_member_email',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.removeEmail',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.remove_member_email',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('remove_member_email'),
}

export type RemoveMemberFromGroupInput = { member_id: string; group_id: string }

export type RemoveMemberFromGroupOutput = null

export type RemoveMemberFromGroupError = 'PermissionError' | 'ValidationError'

const operationRemoveMemberFromGroup: MutationRef<
  RemoveMemberFromGroupInput,
  RemoveMemberFromGroupOutput,
  RemoveMemberFromGroupError
> = {
  id: 'remove_member_from_group',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.removeMemberFromGroup',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.remove_member_from_group',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('remove_member_from_group'),
}

export type RemoveMemberFromMailingListInput = { member_id: string; list_id: string }

export type RemoveMemberFromMailingListOutput = null

export type RemoveMemberFromMailingListError = 'PermissionError' | 'ValidationError'

const operationRemoveMemberFromMailingList: MutationRef<
  RemoveMemberFromMailingListInput,
  RemoveMemberFromMailingListOutput,
  RemoveMemberFromMailingListError
> = {
  id: 'remove_member_from_mailing_list',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.removeMemberFromMailingList',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.remove_member_from_mailing_list',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('remove_member_from_mailing_list'),
}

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

export type SetDomainEnabledError = 'PermissionError' | 'ValidationError'

const operationSetDomainEnabled: MutationRef<
  SetDomainEnabledInput,
  SetDomainEnabledOutput,
  SetDomainEnabledError
> = {
  id: 'set_domain_enabled',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.domains.setEnabled',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.set_domain_enabled',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('set_domain_enabled'),
}

export type SetGroupEmailEnabledInput = { group_id: string; email: string; enabled: number }

export type SetGroupEmailEnabledOutput = null

export type SetGroupEmailEnabledError = 'PermissionError' | 'ValidationError'

const operationSetGroupEmailEnabled: MutationRef<
  SetGroupEmailEnabledInput,
  SetGroupEmailEnabledOutput,
  SetGroupEmailEnabledError
> = {
  id: 'set_group_email_enabled',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.setEmailEnabled',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.set_group_email_enabled',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('set_group_email_enabled'),
}

export type SetGroupReceivingEnabledInput = { group_id: string; enabled: boolean }

export type SetGroupReceivingEnabledOutput = null

export type SetGroupReceivingEnabledError = 'PermissionError' | 'ValidationError'

const operationSetGroupReceivingEnabled: MutationRef<
  SetGroupReceivingEnabledInput,
  SetGroupReceivingEnabledOutput,
  SetGroupReceivingEnabledError
> = {
  id: 'set_group_receiving_enabled',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.setReceivingEnabled',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.set_group_receiving_enabled',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('set_group_receiving_enabled'),
}

export type SetMailingListEmailEnabledInput = { list_id: string; email: string; enabled: number }

export type SetMailingListEmailEnabledOutput = null

export type SetMailingListEmailEnabledError = 'PermissionError' | 'ValidationError'

const operationSetMailingListEmailEnabled: MutationRef<
  SetMailingListEmailEnabledInput,
  SetMailingListEmailEnabledOutput,
  SetMailingListEmailEnabledError
> = {
  id: 'set_mailing_list_email_enabled',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.setEmailEnabled',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.set_mailing_list_email_enabled',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('set_mailing_list_email_enabled'),
}

export type SetMemberEmailEnabledInput = { member_id: string; email: string; enabled: number }

export type SetMemberEmailEnabledOutput = null

export type SetMemberEmailEnabledError = 'PermissionError' | 'ValidationError'

const operationSetMemberEmailEnabled: MutationRef<
  SetMemberEmailEnabledInput,
  SetMemberEmailEnabledOutput,
  SetMemberEmailEnabledError
> = {
  id: 'set_member_email_enabled',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.setEmailEnabled',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.set_member_email_enabled',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('set_member_email_enabled'),
}

export type SetMemberReceivingEnabledInput = { member_id: string; enabled: boolean }

export type SetMemberReceivingEnabledOutput = null

export type SetMemberReceivingEnabledError = 'PermissionError' | 'ValidationError'

const operationSetMemberReceivingEnabled: MutationRef<
  SetMemberReceivingEnabledInput,
  SetMemberReceivingEnabledOutput,
  SetMemberReceivingEnabledError
> = {
  id: 'set_member_receiving_enabled',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.members.setReceivingEnabled',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.set_member_receiving_enabled',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('set_member_receiving_enabled'),
}

export type UpdateDomainOutputDnsGroup = {
  key: string
  label: string
  description: string
  is_mandatory: boolean
}

export type UpdateDomainOutputDnsRecord = {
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

export type UpdateDomainOutputDomain = {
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
  dns_record_groups: Array<UpdateDomainOutputDnsGroup>
  dns_records: Array<UpdateDomainOutputDnsRecord>
}

export type UpdateDomainOutputDomainRow = {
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

export type UpdateDomainInput = {
  domain_id: string
  description?: string | null
  catch_all_address?: string | null
  sub_addressing?: boolean | null
  allow_relaying?: boolean | null
}

export type UpdateDomainOutput = UpdateDomainOutputDomainRow | UpdateDomainOutputDomain

export type UpdateDomainError = 'PermissionError' | 'ValidationError'

const operationUpdateDomain: MutationRef<UpdateDomainInput, UpdateDomainOutput, UpdateDomainError> =
  {
    id: 'update_domain',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'admin.domains.update',
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.mail.api.admin.update_domain',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('update_domain'),
  }

export type UpdateGroupInput = {
  group_id: string
  description?: string | null
  quota_gb?: number | null
}

export type UpdateGroupOutput = null

export type UpdateGroupError = 'PermissionError' | 'ValidationError'

const operationUpdateGroup: MutationRef<UpdateGroupInput, UpdateGroupOutput, UpdateGroupError> = {
  id: 'update_group',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.groups.update',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.update_group',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_group'),
}

export type UpdateMailingListInput = { list_id: string; description?: string | null }

export type UpdateMailingListOutput = null

export type UpdateMailingListError = 'PermissionError' | 'ValidationError'

const operationUpdateMailingList: MutationRef<
  UpdateMailingListInput,
  UpdateMailingListOutput,
  UpdateMailingListError
> = {
  id: 'update_mailing_list',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.mailingLists.update',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.update_mailing_list',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_mailing_list'),
}

export type UpdateMemberInput = {
  member_id: string
  role?: string | null
  description?: string | null
  quota_gb?: number | null
  locale?: string | null
  time_zone?: string | null
}

export type UpdateMemberOutput = null

export type UpdateMemberError = 'PermissionError' | 'ValidationError'

const operationUpdateMember: MutationRef<UpdateMemberInput, UpdateMemberOutput, UpdateMemberError> =
  {
    id: 'update_member',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'admin.members.update',
    empty: true,
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.mail.api.admin.update_member',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('update_member'),
  }

export type VerifyDomainInput = { domain_id: string }

export type VerifyDomainOutput = { is_verified: boolean }

export type VerifyDomainError = 'PermissionError' | 'ValidationError'

const operationVerifyDomain: MutationRef<VerifyDomainInput, VerifyDomainOutput, VerifyDomainError> =
  {
    id: 'verify_domain',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'admin.domains.verify',
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.mail.api.admin.verify_domain',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('verify_domain'),
  }

export type GetOwnCredentialsOutputCredential = {
  id: string
  description: string
  created_at: string | null
  expires_at: string | null
  is_suite_login: boolean
}

export type GetOwnCredentialsInput = { kind: 'app_password' | 'api_key' }

export type GetOwnCredentialsOutput = Array<GetOwnCredentialsOutputCredential>

export type GetOwnCredentialsError = 'PermissionError' | 'ValidationError' | 'DoesNotExistError'

const operationGetOwnCredentials: QueryRef<
  GetOwnCredentialsInput,
  GetOwnCredentialsOutput,
  GetOwnCredentialsError
> = {
  id: 'get_own_credentials',
  owner: 'mail',
  kind: 'query',
  publicName: 'credentials.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.credentials.get_own_credentials',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_own_credentials'),
}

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

export type CreateOwnCredentialError = 'PermissionError' | 'ValidationError' | 'DoesNotExistError'

const operationCreateOwnCredential: MutationRef<
  CreateOwnCredentialInput,
  CreateOwnCredentialOutput,
  CreateOwnCredentialError
> = {
  id: 'create_own_credential',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'credentials.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.credentials.create_own_credential',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('create_own_credential'),
}

export type RevokeOwnCredentialInput = { kind: 'app_password' | 'api_key'; id: string }

export type RevokeOwnCredentialOutput = null

export type RevokeOwnCredentialError = 'PermissionError' | 'ValidationError' | 'DoesNotExistError'

const operationRevokeOwnCredential: MutationRef<
  RevokeOwnCredentialInput,
  RevokeOwnCredentialOutput,
  RevokeOwnCredentialError
> = {
  id: 'revoke_own_credential',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'credentials.revoke',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.credentials.revoke_own_credential',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('revoke_own_credential'),
}

export type GetMemberCredentialsOutputCredential = {
  id: string
  description: string
  created_at: string | null
  expires_at: string | null
  is_suite_login: boolean
}

export type GetMemberCredentialsInput = { kind: 'app_password' | 'api_key'; member_id: string }

export type GetMemberCredentialsOutput = Array<GetMemberCredentialsOutputCredential>

export type GetMemberCredentialsError = 'PermissionError' | 'ValidationError' | 'DoesNotExistError'

const operationGetMemberCredentials: QueryRef<
  GetMemberCredentialsInput,
  GetMemberCredentialsOutput,
  GetMemberCredentialsError
> = {
  id: 'get_member_credentials',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.credentials.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.credentials.get_member_credentials',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_member_credentials'),
}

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

export type CreateMemberCredentialError =
  'PermissionError' | 'ValidationError' | 'DoesNotExistError'

const operationCreateMemberCredential: MutationRef<
  CreateMemberCredentialInput,
  CreateMemberCredentialOutput,
  CreateMemberCredentialError
> = {
  id: 'create_member_credential',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.credentials.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.credentials.create_member_credential',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError', 'DoesNotExistError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('create_member_credential'),
}

export type RevokeMemberCredentialInput = {
  kind: 'app_password' | 'api_key'
  id: string
  member_id: string
}

export type RevokeMemberCredentialOutput = null

export type RevokeMemberCredentialError =
  'PermissionError' | 'ValidationError' | 'DoesNotExistError'

const operationRevokeMemberCredential: MutationRef<
  RevokeMemberCredentialInput,
  RevokeMemberCredentialOutput,
  RevokeMemberCredentialError
> = {
  id: 'revoke_member_credential',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.credentials.revoke',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.credentials.revoke_member_credential',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError', 'DoesNotExistError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('revoke_member_credential'),
}

export type RenewMemberSuiteLoginInput = { member_id: string }

export type RenewMemberSuiteLoginOutput = null

export type RenewMemberSuiteLoginError = 'PermissionError' | 'ValidationError' | 'DoesNotExistError'

const operationRenewMemberSuiteLogin: MutationRef<
  RenewMemberSuiteLoginInput,
  RenewMemberSuiteLoginOutput,
  RenewMemberSuiteLoginError
> = {
  id: 'renew_member_suite_login',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'admin.credentials.renewSuiteLogin',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.credentials.renew_member_suite_login',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError', 'DoesNotExistError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('renew_member_suite_login'),
}

export type AddIdentityInputAddress = { display_name: string | null; email: string }

export type AddIdentityInput = {
  account: string
  email: string
  name?: string | null
  reply_to?: Array<AddIdentityInputAddress> | null
  bcc?: Array<AddIdentityInputAddress> | null
  text_signature?: string | null
  html_signature?: string | null
}

export type AddIdentityOutput = string

export type AddIdentityError = 'PermissionError' | 'ValidationError'

const operationAddIdentity: MutationRef<AddIdentityInput, AddIdentityOutput, AddIdentityError> = {
  id: 'add_identity',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'identities.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.identity.identity.add_identity',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_identity'),
}

export type DeleteIdentityNamesInput = { names: Array<string> }

export type DeleteIdentityNamesOutput = null

export type DeleteIdentityNamesError = 'PermissionError' | 'ValidationError'

const operationDeleteIdentityNames: MutationRef<
  DeleteIdentityNamesInput,
  DeleteIdentityNamesOutput,
  DeleteIdentityNamesError
> = {
  id: 'delete_identity_names',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'identities.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.identity.identity.bulk_delete',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_identity_names'),
}

export type GetDmarcReportOutputAuthenticationResult = {
  domain?: string
  selector?: string
  scope?: string
  result?: string
}

export type GetDmarcReportOutputDmarcPolicy = {
  domain?: string
  testing_mode?: boolean
  adkim?: string | null
  aspf?: string | null
  p?: string | null
  sp?: string | null
  pct?: number
  fo?: string
}

export type GetDmarcReportOutputDmarcRecord = {
  source_ip: string | null
  count: number
  disposition: string | null
  dkim: string | null
  spf: string | null
  header_from: string | null
  envelope_from: string | null
  envelope_to: string | null
  override_reasons: string | null
  dkim_results: Array<GetDmarcReportOutputAuthenticationResult>
  spf_results: Array<GetDmarcReportOutputAuthenticationResult>
}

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
  policy: GetDmarcReportOutputDmarcPolicy
  errors: string | null
  pass_rate: number | null
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  records: Array<GetDmarcReportOutputDmarcRecord>
}

export type GetDmarcReportError = 'PermissionError' | 'ValidationError'

const operationGetDmarcReport: QueryRef<
  GetDmarcReportInput,
  GetDmarcReportOutput,
  GetDmarcReportError
> = {
  id: 'get_dmarc_report',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.dmarc.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_dmarc_report',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_dmarc_report'),
}

export type GetDmarcSummaryOutputDmarcDomain = {
  reports: number
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  pass_rate: number | null
  domain: string | null
}

export type GetDmarcSummaryOutputDmarcReporter = {
  reports: number
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  pass_rate: number | null
  reporter: string | null
}

export type GetDmarcSummaryOutputDmarcSource = {
  reports: number
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  pass_rate: number | null
  source_ip: string | null
}

export type GetDmarcSummaryOutputDmarcTotals = {
  reports: number
  messages: number
  passed: number
  failed: number
  dkim_passed: number
  spf_passed: number
  pass_rate: number | null
}

export type GetDmarcSummaryInput = { domain_id?: string | null; days?: number }

export type GetDmarcSummaryOutput = {
  since: string | null
  until: string | null
  totals: GetDmarcSummaryOutputDmarcTotals
  domains: Array<GetDmarcSummaryOutputDmarcDomain>
  sources: Array<GetDmarcSummaryOutputDmarcSource>
  reporters: Array<GetDmarcSummaryOutputDmarcReporter>
}

export type GetDmarcSummaryError = 'PermissionError' | 'ValidationError'

const operationGetDmarcSummary: QueryRef<
  GetDmarcSummaryInput,
  GetDmarcSummaryOutput,
  GetDmarcSummaryError
> = {
  id: 'get_dmarc_summary',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.dmarc.summary',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_dmarc_summary',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_dmarc_summary'),
}

export type GetTlsReportOutputTlsFailure = {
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

export type GetTlsReportOutputTlsPolicy = {
  policy_type: string | null
  policy_domain: string | null
  mx_hosts: Array<string>
  policy_strings: Array<string>
  successful: number
  failed: number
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
  policies: Array<GetTlsReportOutputTlsPolicy>
  failures: Array<GetTlsReportOutputTlsFailure>
}

export type GetTlsReportError = 'PermissionError' | 'ValidationError'

const operationGetTlsReport: QueryRef<GetTlsReportInput, GetTlsReportOutput, GetTlsReportError> = {
  id: 'get_tls_report',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.tls.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_tls_report',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_tls_report'),
}

export type GetTlsSummaryOutputFailureType = {
  result_type: string | null
  reports: number
  failed: number
}

export type GetTlsSummaryOutputTlsDomain = {
  reports: number
  sessions: number
  successful: number
  failed: number
  success_rate: number | null
  domain: string | null
}

export type GetTlsSummaryOutputTlsReporter = {
  reports: number
  sessions: number
  successful: number
  failed: number
  success_rate: number | null
  reporter: string | null
}

export type GetTlsSummaryOutputTlsTotals = {
  reports: number
  sessions: number
  successful: number
  failed: number
  success_rate: number | null
}

export type GetTlsSummaryInput = { domain_id?: string | null; days?: number }

export type GetTlsSummaryOutput = {
  since: string | null
  until: string | null
  totals: GetTlsSummaryOutputTlsTotals
  domains: Array<GetTlsSummaryOutputTlsDomain>
  reporters: Array<GetTlsSummaryOutputTlsReporter>
  failures: Array<GetTlsSummaryOutputFailureType>
}

export type GetTlsSummaryError = 'PermissionError' | 'ValidationError'

const operationGetTlsSummary: QueryRef<
  GetTlsSummaryInput,
  GetTlsSummaryOutput,
  GetTlsSummaryError
> = {
  id: 'get_tls_summary',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.tls.summary',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_tls_summary',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_tls_summary'),
}

export type GetOverviewOutputAttentionDomain = {
  name: string
  status: string
  last_verified_at: string | null
}

export type GetOverviewOutputDisabledAccount = { name: string; email: string; full_name: string }

export type GetOverviewOutputInviteCount = {
  pending: number
  expiring_soon: number
  expired: number
}

export type GetOverviewOutputLimits = {
  max_domains?: number
  max_accounts?: number
  max_groups?: number
  max_mailing_lists?: number
  max_disk_gb?: number
}

export type GetOverviewOutputMemberCount = { total: number; disabled: number }

export type GetOverviewOutputRecentAccount = {
  name: string
  email: string
  full_name: string
  user_image: string | null
  enabled: boolean
  joined_on: string | null
}

export type GetOverviewOutputSite = {
  site: string | null
  title: string | null
  status: string | null
  cluster: string | null
  mail_hostname: string | null
  jmap_url: string | null
  contact_email: string | null
}

export type GetOverviewOutputStorage = { used_bytes: number | null; max_gb: number | null }

export type GetOverviewOutputWorkspace = { name: string | null; logo: string | null }

export type GetOverviewInput = Record<string, never>

export type GetOverviewOutput = {
  members: GetOverviewOutputMemberCount | null
  pending_invites: number | null
  domains: number | null
  groups: number | null
  mailing_lists: number | null
  limits: GetOverviewOutputLimits | null
  storage?: GetOverviewOutputStorage
  site?: GetOverviewOutputSite
  domains_needing_attention?: Array<GetOverviewOutputAttentionDomain>
  invites?: GetOverviewOutputInviteCount
  recent_accounts?: Array<GetOverviewOutputRecentAccount>
  disabled_accounts?: Array<GetOverviewOutputDisabledAccount>
  workspace?: GetOverviewOutputWorkspace
}

export type GetOverviewError = 'PermissionError'

const operationGetOverview: QueryRef<GetOverviewInput, GetOverviewOutput, GetOverviewError> = {
  id: 'get_overview',
  owner: 'mail',
  kind: 'query',
  publicName: 'admin.overview.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.admin.get_overview',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_overview'),
}

export type GetContactCardsInputContactFilter = {
  text?: string
  email?: string
  name?: string
  inAddressBook?: string
  notInAddressBook?: string
  kind?: string
  hasEmail?: boolean
  operator?: string
  conditions?: Array<GetContactCardsInputContactFilter>
}

export type GetContactCardsOutputContactSummary = {
  id: string
  full_name: string | null
  kind: string | null
  emails: Array<GetContactCardsOutputEmail>
}

export type GetContactCardsOutputEmail = {
  address: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type GetContactCardsInput = {
  account: string
  filter?: GetContactCardsInputContactFilter | null
  limit?: number
  start?: number
}

export type GetContactCardsOutput = {
  rows: Array<GetContactCardsOutputContactSummary>
  total: number
}

export type GetContactCardsError = 'PermissionError' | 'ValidationError'

const operationGetContactCards: PageRef<
  GetContactCardsInput,
  GetContactCardsOutputContactSummary,
  GetContactCardsError,
  GetContactCardsOutput
> = {
  id: 'get_contact_cards',
  owner: 'mail',
  kind: 'query',
  publicName: 'contacts.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'rows', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.contacts.get_contact_cards',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_contact_cards'),
}

export type GetContactsInputContactFilter = {
  text?: string
  email?: string
  name?: string
  inAddressBook?: string
  notInAddressBook?: string
  kind?: string
  hasEmail?: boolean
  operator?: string
  conditions?: Array<GetContactsInputContactFilter>
}

export type GetContactsOutputRecipientContact = {
  full_name: string | null
  email: string | null
  user_image: string | null
}

export type GetContactsInput = {
  account: string
  filter?: GetContactsInputContactFilter | null
  limit?: number
  start?: number
}

export type GetContactsOutput = Array<GetContactsOutputRecipientContact>

export type GetContactsError = 'PermissionError' | 'ValidationError'

const operationGetContacts: QueryRef<GetContactsInput, GetContactsOutput, GetContactsError> = {
  id: 'get_contacts',
  owner: 'mail',
  kind: 'query',
  publicName: 'contacts.emails',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.contacts.get_contacts',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_contacts'),
}

export type GetAddressBookContactCountInput = { account: string; address_book: string }

export type GetAddressBookContactCountOutput = number

export type GetAddressBookContactCountError = 'PermissionError' | 'ValidationError'

const operationGetAddressBookContactCount: QueryRef<
  GetAddressBookContactCountInput,
  GetAddressBookContactCountOutput,
  GetAddressBookContactCountError
> = {
  id: 'get_address_book_contact_count',
  owner: 'mail',
  kind: 'query',
  publicName: 'addressBooks.contactCount',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.contacts.get_address_book_contact_count',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_address_book_contact_count'),
}

export type AddContactCardInputEmail = {
  address: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type AddContactCardInputPhone = {
  number: string | null
  type?: string | null
  label?: string | null
  contexts?: string | null
}

export type AddContactCardInputPostalAddress = {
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

export type AddContactCardInput = {
  account: string
  address_book_ids: Array<string>
  full_name?: string | null
  kind?: string | null
  emails?: Array<AddContactCardInputEmail> | null
  phones?: Array<AddContactCardInputPhone> | null
  addresses?: Array<AddContactCardInputPostalAddress> | null
}

export type AddContactCardOutput = string

export type AddContactCardError = 'PermissionError' | 'ValidationError'

const operationAddContactCard: MutationRef<
  AddContactCardInput,
  AddContactCardOutput,
  AddContactCardError
> = {
  id: 'add_contact_card',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'contacts.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.contact_card.contact_card.add_contact_card',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_contact_card'),
}

export type DeleteContactCardsInput = { account: string; ids: Array<string> }

export type DeleteContactCardsOutput = null

export type DeleteContactCardsError = 'PermissionError' | 'ValidationError'

const operationDeleteContactCards: MutationRef<
  DeleteContactCardsInput,
  DeleteContactCardsOutput,
  DeleteContactCardsError
> = {
  id: 'delete_contact_cards',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'contacts.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.contact_card.contact_card.delete_contact_cards',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_contact_cards'),
}

export type ContactCardAddToAddressBookInput = {
  account: string
  ids: Array<string>
  address_book_id: string
}

export type ContactCardAddToAddressBookOutput = null

export type ContactCardAddToAddressBookError = 'PermissionError' | 'ValidationError'

const operationContactCardAddToAddressBook: MutationRef<
  ContactCardAddToAddressBookInput,
  ContactCardAddToAddressBookOutput,
  ContactCardAddToAddressBookError
> = {
  id: 'contact_card_add_to_address_book',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'contacts.addToBook',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.contact_card.contact_card.contact_card_add_to_address_book',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('contact_card_add_to_address_book'),
}

export type ContactCardRemoveFromAddressBookInput = {
  account: string
  ids: Array<string>
  address_book_id: string
}

export type ContactCardRemoveFromAddressBookOutput = null

export type ContactCardRemoveFromAddressBookError = 'PermissionError' | 'ValidationError'

const operationContactCardRemoveFromAddressBook: MutationRef<
  ContactCardRemoveFromAddressBookInput,
  ContactCardRemoveFromAddressBookOutput,
  ContactCardRemoveFromAddressBookError
> = {
  id: 'contact_card_remove_from_address_book',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'contacts.removeFromBook',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.contact_card.contact_card.contact_card_remove_from_address_book',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('contact_card_remove_from_address_book'),
}

export type AddAddressBookInput = {
  account: string
  name: string
  description?: string | null
  sort_order?: number
  default?: boolean
  subscribed?: boolean
}

export type AddAddressBookOutput = string

export type AddAddressBookError = 'PermissionError' | 'ValidationError'

const operationAddAddressBook: MutationRef<
  AddAddressBookInput,
  AddAddressBookOutput,
  AddAddressBookError
> = {
  id: 'add_address_book',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'addressBooks.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.address_book.address_book.add_address_book',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_address_book'),
}

export type DeleteAddressBooksInput = { account: string; ids: Array<string> }

export type DeleteAddressBooksOutput = null

export type DeleteAddressBooksError = 'PermissionError' | 'ValidationError'

const operationDeleteAddressBooks: MutationRef<
  DeleteAddressBooksInput,
  DeleteAddressBooksOutput,
  DeleteAddressBooksError
> = {
  id: 'delete_address_books',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'addressBooks.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.address_book.address_book.delete_address_books',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_address_books'),
}

export type GetThreadsOutputActing = {
  token: string
  action: string
  mailbox: string | null
  state: 'running' | 'done' | 'failed' | 'undoing' | 'undone'
  done: number
  total: number
}

export type GetThreadsOutputAttachment = {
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

export type GetThreadsOutputBeforeDraft = {
  from_name: string | null
  from_email: string | null
  preview: string
  recipients: Array<GetThreadsOutputRecipient>
}

export type GetThreadsOutputCopy = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<GetThreadsOutputMailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
}

export type GetThreadsOutputMailboxRef = {
  mailbox: string
  mailbox_id: string
  mailbox_name: string | null
}

export type GetThreadsOutputMessage = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<GetThreadsOutputMailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
  message_id: string | null
  in_reply_to: string | null
  pinned_in?: Array<string>
  reacts_with: Array<string>
  reactions?: Array<GetThreadsOutputReaction>
  subject: string | null
  has_body: 0 | 1
  mailing_list?: 0 | 1
  cannot_react?: string | null
  html_body?: string | null
  text_body?: string | null
  preview?: string
  recipients?: Array<GetThreadsOutputRecipient>
  reply_to?: Array<GetThreadsOutputReplyAddress>
  attachments?: Array<GetThreadsOutputAttachment>
  dsn_blob_id?: string | null
  duplicates?: Array<GetThreadsOutputCopy>
  user_image?: string | null
}

export type GetThreadsOutputParticipant = {
  name: string
  email: string
  unread: boolean
  first: boolean
}

export type GetThreadsOutputReaction = {
  emoji: string
  from_name: string | null
  from_email: string | null
}

export type GetThreadsOutputRecipient = {
  type: 'To' | 'Cc' | 'Bcc'
  email: string
  display_name: string | null
}

export type GetThreadsOutputReplyAddress = { email: string; display_name: string | null }

export type GetThreadsOutputThread = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<GetThreadsOutputMailboxRef>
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
  recipients: Array<GetThreadsOutputRecipient>
  attachments: Array<GetThreadsOutputAttachment>
  user_image?: string | null
  participants: Array<GetThreadsOutputParticipant>
  participant_count: number
  message_count: number
  latest_received_at: string | null
  lone_sender: string | null
  filed_in: Array<GetThreadsOutputMailboxRef>
  folder_ids: Array<string>
  sole_folder_ids: Array<string>
  holds_received: 0 | 1
  can_archive: 0 | 1
  can_unarchive: 0 | 1
  draft_ids: Array<string>
  acting?: GetThreadsOutputActing | null
  before_draft?: GetThreadsOutputBeforeDraft | null
  draft_message?: GetThreadsOutputMessage | null
}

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
  rows: Array<GetThreadsOutputThread>
  mailbox: string
  has_more: boolean
  next_cursor: string | null
  query_state: string | null
}

export type GetThreadsError = 'PermissionError' | 'ValidationError'

const operationGetThreads: PageRef<
  GetThreadsInput,
  GetThreadsOutputThread,
  GetThreadsError,
  GetThreadsOutput
> = {
  id: 'get_threads',
  owner: 'mail',
  kind: 'query',
  publicName: 'threads.list',
  envelope: 'message',
  page: { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_threads',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_threads'),
}

export type GetUnifiedThreadsOutputActing = {
  token: string
  action: string
  mailbox: string | null
  state: 'running' | 'done' | 'failed' | 'undoing' | 'undone'
  done: number
  total: number
}

export type GetUnifiedThreadsOutputAttachment = {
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

export type GetUnifiedThreadsOutputBeforeDraft = {
  from_name: string | null
  from_email: string | null
  preview: string
  recipients: Array<GetUnifiedThreadsOutputRecipient>
}

export type GetUnifiedThreadsOutputCopy = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<GetUnifiedThreadsOutputMailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
}

export type GetUnifiedThreadsOutputMailboxRef = {
  mailbox: string
  mailbox_id: string
  mailbox_name: string | null
}

export type GetUnifiedThreadsOutputMessage = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<GetUnifiedThreadsOutputMailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
  message_id: string | null
  in_reply_to: string | null
  pinned_in?: Array<string>
  reacts_with: Array<string>
  reactions?: Array<GetUnifiedThreadsOutputReaction>
  subject: string | null
  has_body: 0 | 1
  mailing_list?: 0 | 1
  cannot_react?: string | null
  html_body?: string | null
  text_body?: string | null
  preview?: string
  recipients?: Array<GetUnifiedThreadsOutputRecipient>
  reply_to?: Array<GetUnifiedThreadsOutputReplyAddress>
  attachments?: Array<GetUnifiedThreadsOutputAttachment>
  dsn_blob_id?: string | null
  duplicates?: Array<GetUnifiedThreadsOutputCopy>
  user_image?: string | null
}

export type GetUnifiedThreadsOutputParticipant = {
  name: string
  email: string
  unread: boolean
  first: boolean
}

export type GetUnifiedThreadsOutputReaction = {
  emoji: string
  from_name: string | null
  from_email: string | null
}

export type GetUnifiedThreadsOutputRecipient = {
  type: 'To' | 'Cc' | 'Bcc'
  email: string
  display_name: string | null
}

export type GetUnifiedThreadsOutputReplyAddress = { email: string; display_name: string | null }

export type GetUnifiedThreadsOutputThread = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<GetUnifiedThreadsOutputMailboxRef>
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
  recipients: Array<GetUnifiedThreadsOutputRecipient>
  attachments: Array<GetUnifiedThreadsOutputAttachment>
  user_image?: string | null
  participants: Array<GetUnifiedThreadsOutputParticipant>
  participant_count: number
  message_count: number
  latest_received_at: string | null
  lone_sender: string | null
  filed_in: Array<GetUnifiedThreadsOutputMailboxRef>
  folder_ids: Array<string>
  sole_folder_ids: Array<string>
  holds_received: 0 | 1
  can_archive: 0 | 1
  can_unarchive: 0 | 1
  draft_ids: Array<string>
  acting?: GetUnifiedThreadsOutputActing | null
  before_draft?: GetUnifiedThreadsOutputBeforeDraft | null
  draft_message?: GetUnifiedThreadsOutputMessage | null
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
  rows: Array<GetUnifiedThreadsOutputThread>
  has_more: boolean
  next_cursor: string | null
  unavailable_accounts?: Array<string>
}

export type GetUnifiedThreadsError = 'PermissionError' | 'ValidationError'

const operationGetUnifiedThreads: PageRef<
  GetUnifiedThreadsInput,
  GetUnifiedThreadsOutputThread,
  GetUnifiedThreadsError,
  GetUnifiedThreadsOutput
> = {
  id: 'get_unified_threads',
  owner: 'mail',
  kind: 'query',
  publicName: 'unified.threads',
  envelope: 'message',
  page: { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_unified_threads',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_unified_threads'),
}

export type GetTabCountsOutputTabCount = {
  category: 'primary' | 'updates' | 'forums' | 'promotions' | 'social'
  unread_threads: number
  newest: Array<GetTabCountsOutputTabMail>
}

export type GetTabCountsOutputTabMail = {
  received_at: string
  from_name: string | null
  from_email: string
}

export type GetTabCountsInput = { account: string; mailbox: string }

export type GetTabCountsOutput = Array<GetTabCountsOutputTabCount>

export type GetTabCountsError = 'PermissionError' | 'ValidationError'

const operationGetTabCounts: QueryRef<GetTabCountsInput, GetTabCountsOutput, GetTabCountsError> = {
  id: 'get_tab_counts',
  owner: 'mail',
  kind: 'query',
  publicName: 'tabs.counts',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_tab_counts',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_tab_counts'),
}

export type GetUnifiedTabCountsOutputTabCount = {
  category: 'primary' | 'updates' | 'forums' | 'promotions' | 'social'
  unread_threads: number
  newest: Array<GetUnifiedTabCountsOutputTabMail>
}

export type GetUnifiedTabCountsOutputTabMail = {
  received_at: string
  from_name: string | null
  from_email: string
}

export type GetUnifiedTabCountsInput = { folder: string }

export type GetUnifiedTabCountsOutput = Array<GetUnifiedTabCountsOutputTabCount>

export type GetUnifiedTabCountsError = 'PermissionError' | 'ValidationError'

const operationGetUnifiedTabCounts: QueryRef<
  GetUnifiedTabCountsInput,
  GetUnifiedTabCountsOutput,
  GetUnifiedTabCountsError
> = {
  id: 'get_unified_tab_counts',
  owner: 'mail',
  kind: 'query',
  publicName: 'unified.tabCounts',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_unified_tab_counts',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_unified_tab_counts'),
}

export type ClearListOutputClearedMail = {
  account: string
  ids: Array<string>
  mails?: Array<ClearListOutputMembership>
}

export type ClearListOutputMembership = { id: string; mailbox_ids: Array<string>; junk: number }

export type ClearListInput = {
  action: 'read' | 'archive' | 'trash'
  account?: string | null
  mailbox?: string | null
  folder?: string | null
  category?: string | null
  filter_by?: string | null
}

export type ClearListOutput = { cleared: Array<ClearListOutputClearedMail>; failed: Array<string> }

export type ClearListError = 'PermissionError' | 'ValidationError'

const operationClearList: MutationRef<ClearListInput, ClearListOutput, ClearListError> = {
  id: 'clear_list',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.clearList',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.clear_list',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('clear_list'),
}

export type OpenConversationOutputActing = {
  token: string
  action: string
  mailbox: string | null
  state: 'running' | 'done' | 'failed' | 'undoing' | 'undone'
  done: number
  total: number
}

export type OpenConversationOutputAttachment = {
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

export type OpenConversationOutputCopyEntry = {
  id: string
  received_at: string
  seen: 0 | 1
  draft: 0 | 1
  flagged: 0 | 1
  junk: 0 | 1
  mailbox_ids: Array<string>
}

export type OpenConversationOutputIndexEntry = {
  id: string
  received_at: string
  seen: 0 | 1
  draft: 0 | 1
  flagged: 0 | 1
  junk: 0 | 1
  mailbox_ids: Array<string>
  unscreened: 0 | 1
  pinned_in?: Array<string>
  reactions?: Array<OpenConversationOutputReaction>
  duplicates?: Array<OpenConversationOutputCopyEntry>
}

export type OpenConversationOutputMessageContent = {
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
  recipients: Array<OpenConversationOutputRecipient>
  reply_to: Array<OpenConversationOutputReplyAddress>
  attachments: Array<OpenConversationOutputAttachment>
  dsn_blob_id: string | null
  user_image?: string | null
}

export type OpenConversationOutputReaction = {
  emoji: string
  from_name: string | null
  from_email: string | null
}

export type OpenConversationOutputRecipient = {
  type: 'To' | 'Cc' | 'Bcc'
  email: string
  display_name: string | null
}

export type OpenConversationOutputReplyAddress = { email: string; display_name: string | null }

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
  acting?: OpenConversationOutputActing | null
  index: Array<OpenConversationOutputIndexEntry>
  messages: Array<OpenConversationOutputMessageContent>
}

export type OpenConversationError = 'PermissionError' | 'ValidationError'

const operationOpenConversation: QueryRef<
  OpenConversationInput,
  OpenConversationOutput,
  OpenConversationError
> = {
  id: 'open_conversation',
  owner: 'mail',
  kind: 'query',
  publicName: 'threads.open',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.open_conversation',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('open_conversation'),
}

export type ReadMessagesOutputAttachment = {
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

export type ReadMessagesOutputMessageContent = {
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
  recipients: Array<ReadMessagesOutputRecipient>
  reply_to: Array<ReadMessagesOutputReplyAddress>
  attachments: Array<ReadMessagesOutputAttachment>
  dsn_blob_id: string | null
  user_image?: string | null
}

export type ReadMessagesOutputRecipient = {
  type: 'To' | 'Cc' | 'Bcc'
  email: string
  display_name: string | null
}

export type ReadMessagesOutputReplyAddress = { email: string; display_name: string | null }

export type ReadMessagesInput = { account: string; ids: Array<string>; full?: boolean }

export type ReadMessagesOutput = Array<ReadMessagesOutputMessageContent>

export type ReadMessagesError = 'PermissionError' | 'ValidationError'

const operationReadMessages: QueryRef<ReadMessagesInput, ReadMessagesOutput, ReadMessagesError> = {
  id: 'read_messages',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.read',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.read_messages',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('read_messages'),
}

export type SearchMailsInputSearchFilter = {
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
  conditions?: Array<SearchMailsInputSearchFilter>
  all_accounts?: string | boolean
}

export type SearchMailsOutputActing = {
  token: string
  action: string
  mailbox: string | null
  state: 'running' | 'done' | 'failed' | 'undoing' | 'undone'
  done: number
  total: number
}

export type SearchMailsOutputAttachment = {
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

export type SearchMailsOutputBeforeDraft = {
  from_name: string | null
  from_email: string | null
  preview: string
  recipients: Array<SearchMailsOutputRecipient>
}

export type SearchMailsOutputCopy = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<SearchMailsOutputMailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
}

export type SearchMailsOutputMailboxRef = {
  mailbox: string
  mailbox_id: string
  mailbox_name: string | null
}

export type SearchMailsOutputMessage = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<SearchMailsOutputMailboxRef>
  seen: 0 | 1
  junk: 0 | 1
  flagged: 0 | 1
  draft: 0 | 1
  unscreened?: 0 | 1
  message_id: string | null
  in_reply_to: string | null
  pinned_in?: Array<string>
  reacts_with: Array<string>
  reactions?: Array<SearchMailsOutputReaction>
  subject: string | null
  has_body: 0 | 1
  mailing_list?: 0 | 1
  cannot_react?: string | null
  html_body?: string | null
  text_body?: string | null
  preview?: string
  recipients?: Array<SearchMailsOutputRecipient>
  reply_to?: Array<SearchMailsOutputReplyAddress>
  attachments?: Array<SearchMailsOutputAttachment>
  dsn_blob_id?: string | null
  duplicates?: Array<SearchMailsOutputCopy>
  user_image?: string | null
}

export type SearchMailsOutputParticipant = {
  name: string
  email: string
  unread: boolean
  first: boolean
}

export type SearchMailsOutputReaction = {
  emoji: string
  from_name: string | null
  from_email: string | null
}

export type SearchMailsOutputRecipient = {
  type: 'To' | 'Cc' | 'Bcc'
  email: string
  display_name: string | null
}

export type SearchMailsOutputReplyAddress = { email: string; display_name: string | null }

export type SearchMailsOutputSearchRow = {
  name: string
  id: string
  thread_id: string
  from_name: string | null
  from_email: string
  received_at: string
  mailboxes: Array<SearchMailsOutputMailboxRef>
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
  recipients: Array<SearchMailsOutputRecipient>
  attachments: Array<SearchMailsOutputAttachment>
  user_image?: string | null
  participants: Array<SearchMailsOutputParticipant>
  participant_count: number
  message_count: number
  latest_received_at: string | null
  lone_sender: string | null
  filed_in: Array<SearchMailsOutputMailboxRef>
  folder_ids: Array<string>
  sole_folder_ids: Array<string>
  holds_received: 0 | 1
  can_archive: 0 | 1
  can_unarchive: 0 | 1
  draft_ids: Array<string>
  acting?: SearchMailsOutputActing | null
  before_draft?: SearchMailsOutputBeforeDraft | null
  draft_message?: SearchMailsOutputMessage | null
  match_copies: Array<SearchMailsOutputCopy>
}

export type SearchMailsInput = {
  account: string
  filter?: SearchMailsInputSearchFilter | null
  limit?: number
  start?: number
  all_accounts?: boolean
  junk_and_trash?: boolean
}

export type SearchMailsOutput = { rows: Array<SearchMailsOutputSearchRow>; total: number }

export type SearchMailsError = 'PermissionError' | 'ValidationError'

const operationSearchMails: PageRef<
  SearchMailsInput,
  SearchMailsOutputSearchRow,
  SearchMailsError,
  SearchMailsOutput
> = {
  id: 'search_mails',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.search',
  envelope: 'message',
  page: { offset: 'start', rows: 'rows', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.search_mails',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('search_mails'),
}

export type CountJunkAndTrashMatchesInputSearchFilter = {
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
  conditions?: Array<CountJunkAndTrashMatchesInputSearchFilter>
  all_accounts?: string | boolean
}

export type CountJunkAndTrashMatchesInput = {
  account: string
  filter?: CountJunkAndTrashMatchesInputSearchFilter | null
  all_accounts?: boolean
}

export type CountJunkAndTrashMatchesOutput = { count: number; junk: boolean; trash: boolean }

export type CountJunkAndTrashMatchesError = 'PermissionError' | 'ValidationError'

const operationCountJunkAndTrashMatches: QueryRef<
  CountJunkAndTrashMatchesInput,
  CountJunkAndTrashMatchesOutput,
  CountJunkAndTrashMatchesError
> = {
  id: 'count_junk_and_trash_matches',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.junkAndTrashCount',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.count_junk_and_trash_matches',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('count_junk_and_trash_matches'),
}

export type GetMimeMessageOutputMimeField = {
  label: string
  value: string | null
  description?: string
}

export type GetMimeMessageInput = { name: string }

export type GetMimeMessageOutput = {
  message: string
  message_id: GetMimeMessageOutputMimeField
  created_at: GetMimeMessageOutputMimeField
  subject: GetMimeMessageOutputMimeField
  from: GetMimeMessageOutputMimeField
  to: GetMimeMessageOutputMimeField
  cc: GetMimeMessageOutputMimeField
  bcc: GetMimeMessageOutputMimeField
  spf?: GetMimeMessageOutputMimeField
  dkim?: GetMimeMessageOutputMimeField
  dmarc?: GetMimeMessageOutputMimeField
}

export type GetMimeMessageError = 'PermissionError' | 'ValidationError'

const operationGetMimeMessage: QueryRef<
  GetMimeMessageInput,
  GetMimeMessageOutput,
  GetMimeMessageError
> = {
  id: 'get_mime_message',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.mime',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_mime_message',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_mime_message'),
}

export type GetUnsubscribeOptionsOutputUnsubscribeOption = {
  one_click: string | null
  mailto: string | null
  link: string | null
  unsubscribed: boolean
}

export type GetUnsubscribeOptionsInput = { account: string; ids: Array<string> }

export type GetUnsubscribeOptionsOutput = {
  [key: string]: GetUnsubscribeOptionsOutputUnsubscribeOption
}

export type GetUnsubscribeOptionsError = 'PermissionError' | 'ValidationError'

const operationGetUnsubscribeOptions: QueryRef<
  GetUnsubscribeOptionsInput,
  GetUnsubscribeOptionsOutput,
  GetUnsubscribeOptionsError
> = {
  id: 'get_unsubscribe_options',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.unsubscribeOptions',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_unsubscribe_options',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_unsubscribe_options'),
}

export type UnsubscribeMailInput = { account: string; id: string }

export type UnsubscribeMailOutput = 'one_click' | 'mailto' | 'already'

export type UnsubscribeMailError = 'PermissionError' | 'ValidationError'

const operationUnsubscribeMail: MutationRef<
  UnsubscribeMailInput,
  UnsubscribeMailOutput,
  UnsubscribeMailError
> = {
  id: 'unsubscribe_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.unsubscribe',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.unsubscribe_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('unsubscribe_mail'),
}

export type GetDeliveryStatusOutputDeliveryRecipient = {
  email: string
  action: string
  status: string
  diagnostic_code: string
  reason: string
  remote_mta: string
  will_retry_until: string
}

export type GetDeliveryStatusInput = { account: string; id: string }

export type GetDeliveryStatusOutput = {
  reporting_mta: string
  arrival_date: string
  original_envelope_id: string
  recipients: Array<GetDeliveryStatusOutputDeliveryRecipient>
  sent_thread_id: string | null
  submission_id: string | null
}

export type GetDeliveryStatusError = 'PermissionError' | 'ValidationError'

const operationGetDeliveryStatus: QueryRef<
  GetDeliveryStatusInput,
  GetDeliveryStatusOutput,
  GetDeliveryStatusError
> = {
  id: 'get_delivery_status',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.deliveryStatus',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_delivery_status',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_delivery_status'),
}

export type CreateMailInputDraftAttachment = {
  filename?: string
  file_url?: string | null
  blob_id?: string
  type?: string
  size?: number | string
  disposition?: string | null
  cid?: string
}

export type CreateMailInputRecipientInput = { email: string; display_name?: string | null }

export type CreateMailOutputRefusedRecipient = {
  email: string
  smtp_reply: string
  suppressed: boolean
}

export type CreateMailInput = {
  account: string
  from_email: string
  to: Array<CreateMailInputRecipientInput>
  cc: Array<CreateMailInputRecipientInput>
  bcc: Array<CreateMailInputRecipientInput>
  subject: string | null
  html_body: string | null
  from_name?: string
  attachments?: Array<CreateMailInputDraftAttachment> | null
  send_at?: string | null
  undo_send?: boolean
  remind_at?: string | null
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
  refused_recipients: Array<CreateMailOutputRefusedRecipient>
  send_at: string | null
  undo_send_period: number | null
}

export type CreateMailError = 'PermissionError' | 'ValidationError'

const operationCreateMail: MutationRef<CreateMailInput, CreateMailOutput, CreateMailError> = {
  id: 'create_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.create_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('create_mail'),
}

export type ReactInput = { account: string; id: string; emoji: string }

export type ReactOutput = { id: string | null; thread_id: string | null }

export type ReactError = 'PermissionError' | 'ValidationError'

const operationReact: MutationRef<ReactInput, ReactOutput, ReactError> = {
  id: 'react',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.react',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.react',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('react'),
}

export type UpdateDraftMailInputDraftAttachment = {
  filename?: string
  file_url?: string | null
  blob_id?: string
  type?: string
  size?: number | string
  disposition?: string | null
  cid?: string
}

export type UpdateDraftMailInputRecipientInput = { email: string; display_name?: string | null }

export type UpdateDraftMailOutputRefusedRecipient = {
  email: string
  smtp_reply: string
  suppressed: boolean
}

export type UpdateDraftMailInput = {
  account: string
  from_email: string
  to: Array<UpdateDraftMailInputRecipientInput>
  cc: Array<UpdateDraftMailInputRecipientInput>
  bcc: Array<UpdateDraftMailInputRecipientInput>
  subject: string | null
  html_body: string | null
  from_name?: string
  attachments?: Array<UpdateDraftMailInputDraftAttachment> | null
  send_at?: string | null
  undo_send?: boolean
  remind_at?: string | null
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
  refused_recipients: Array<UpdateDraftMailOutputRefusedRecipient>
  send_at: string | null
  undo_send_period: number | null
}

export type UpdateDraftMailError = 'PermissionError' | 'ValidationError'

const operationUpdateDraftMail: MutationRef<
  UpdateDraftMailInput,
  UpdateDraftMailOutput,
  UpdateDraftMailError
> = {
  id: 'update_draft_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.updateDraft',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.update_draft_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('update_draft_mail'),
}

export type DeleteMailInput = { account: string; id: string }

export type DeleteMailOutput = null

export type DeleteMailError = 'PermissionError' | 'ValidationError'

const operationDeleteMail: MutationRef<DeleteMailInput, DeleteMailOutput, DeleteMailError> = {
  id: 'delete_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.deleteDraft',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.delete_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_mail'),
}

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

export type ActOnConversationsError = 'PermissionError' | 'ValidationError'

const operationActOnConversations: MutationRef<
  ActOnConversationsInput,
  ActOnConversationsOutput,
  ActOnConversationsError
> = {
  id: 'act_on_conversations',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'conversations.act',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.act_on_conversations',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('act_on_conversations'),
}

export type UndoConversationActionInput = { token: string }

export type UndoConversationActionOutput = Array<string>

export type UndoConversationActionError = 'PermissionError' | 'ValidationError'

const operationUndoConversationAction: MutationRef<
  UndoConversationActionInput,
  UndoConversationActionOutput,
  UndoConversationActionError
> = {
  id: 'undo_conversation_action',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'conversations.undo',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.undo_conversation_action',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('undo_conversation_action'),
}

export type GetConversationActionProgressInput = { token: string }

export type GetConversationActionProgressOutput = {
  state: 'running' | 'done' | 'failed' | 'undoing' | 'undone'
  done: number
  total: number
  left_inbox: boolean
}

export type GetConversationActionProgressError = 'PermissionError' | 'ValidationError'

const operationGetConversationActionProgress: QueryRef<
  GetConversationActionProgressInput,
  GetConversationActionProgressOutput,
  GetConversationActionProgressError
> = {
  id: 'get_conversation_action_progress',
  owner: 'mail',
  kind: 'query',
  publicName: 'conversations.progress',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_conversation_action_progress',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('get_conversation_action_progress'),
}

export type SetFlaggedInput = { account: string; ids: Array<string>; flagged: boolean }

export type SetFlaggedOutput = { ids: Array<string>; flagged: boolean }

export type SetFlaggedError = 'PermissionError' | 'ValidationError'

const operationSetFlagged: MutationRef<SetFlaggedInput, SetFlaggedOutput, SetFlaggedError> = {
  id: 'set_flagged',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.flag',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.set_flagged',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('set_flagged'),
}

export type PinMailsInput = {
  account: string
  ids: Array<string>
  pinned: boolean
  mailbox?: string | null
}

export type PinMailsOutput = { ids: Array<string>; pinned: boolean }

export type PinMailsError = 'PermissionError' | 'ValidationError'

const operationPinMails: MutationRef<PinMailsInput, PinMailsOutput, PinMailsError> = {
  id: 'pin_mails',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.pin',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.pin_mails',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('pin_mails'),
}

export type SnoozeMailsInput = {
  account: string
  ids: Array<string>
  until: string
  leaves?: string | null
}

export type SnoozeMailsOutput = { updated: Array<string>; left_inbox: boolean }

export type SnoozeMailsError = 'PermissionError' | 'ValidationError'

const operationSnoozeMails: MutationRef<SnoozeMailsInput, SnoozeMailsOutput, SnoozeMailsError> = {
  id: 'snooze_mails',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.snooze',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.snooze_mails',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('snooze_mails'),
}

export type UnsnoozeMailsOutputWaited = { until: string; ids: Array<string> }

export type UnsnoozeMailsInput = { account: string; ids: Array<string>; leaves?: string | null }

export type UnsnoozeMailsOutput = {
  updated: Array<string>
  left_inbox: boolean
  waited: Array<UnsnoozeMailsOutputWaited>
}

export type UnsnoozeMailsError = 'PermissionError' | 'ValidationError'

const operationUnsnoozeMails: MutationRef<
  UnsnoozeMailsInput,
  UnsnoozeMailsOutput,
  UnsnoozeMailsError
> = {
  id: 'unsnooze_mails',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.unsnooze',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.unsnooze_mails',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('unsnooze_mails'),
}

export type RemindIfNoReplyInput = { account: string; ids: Array<string>; remind_at: string }

export type RemindIfNoReplyOutput = { remind_at: string | null }

export type RemindIfNoReplyError = 'PermissionError' | 'ValidationError'

const operationRemindIfNoReply: MutationRef<
  RemindIfNoReplyInput,
  RemindIfNoReplyOutput,
  RemindIfNoReplyError
> = {
  id: 'remind_if_no_reply',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.remindIfNoReply',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.remind_if_no_reply',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('remind_if_no_reply'),
}

export type CancelReplyReminderInput = { account: string; thread_id: string }

export type CancelReplyReminderOutput = null

export type CancelReplyReminderError = 'PermissionError' | 'ValidationError'

const operationCancelReplyReminder: MutationRef<
  CancelReplyReminderInput,
  CancelReplyReminderOutput,
  CancelReplyReminderError
> = {
  id: 'cancel_reply_reminder',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.cancelReplyReminder',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.cancel_reply_reminder',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('cancel_reply_reminder'),
}

export type GetReplyReminderInput = { account: string; thread_id: string }

export type GetReplyReminderOutput = { remind_at: string | null }

export type GetReplyReminderError = 'PermissionError' | 'ValidationError'

const operationGetReplyReminder: QueryRef<
  GetReplyReminderInput,
  GetReplyReminderOutput,
  GetReplyReminderError
> = {
  id: 'get_reply_reminder',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.replyReminder',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_reply_reminder',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_reply_reminder'),
}

export type DismissReturnedMailInput = { account: string; thread_ids: Array<string> }

export type DismissReturnedMailOutput = { ids: Array<string>; no_reply_ids: Array<string> }

export type DismissReturnedMailError = 'PermissionError' | 'ValidationError'

const operationDismissReturnedMail: MutationRef<
  DismissReturnedMailInput,
  DismissReturnedMailOutput,
  DismissReturnedMailError
> = {
  id: 'dismiss_returned_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.dismissReturned',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.dismiss_returned_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('dismiss_returned_mail'),
}

export type RestoreReturnedMailInput = {
  account: string
  ids: Array<string>
  no_reply_ids: Array<string>
}

export type RestoreReturnedMailOutput = null

export type RestoreReturnedMailError = 'PermissionError' | 'ValidationError'

const operationRestoreReturnedMail: MutationRef<
  RestoreReturnedMailInput,
  RestoreReturnedMailOutput,
  RestoreReturnedMailError
> = {
  id: 'restore_returned_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.restoreReturned',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.restore_returned_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('restore_returned_mail'),
}

export type SetMailsSeenInput = { account: string; ids: Array<string>; seen: boolean }

export type SetMailsSeenOutput = Array<string>

export type SetMailsSeenError = 'PermissionError' | 'ValidationError'

const operationSetMailsSeen: MutationRef<SetMailsSeenInput, SetMailsSeenOutput, SetMailsSeenError> =
  {
    id: 'set_mails_seen',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'messages.seen',
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.mail.api.mail.set_mails_seen',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('set_mails_seen'),
  }

export type GetReadThreadsInputThreadRef = { account: string; thread_id: string }

export type GetReadThreadsOutputThreadRef = { account: string; thread_id: string }

export type GetReadThreadsInput = { threads: Array<GetReadThreadsInputThreadRef> }

export type GetReadThreadsOutput = Array<GetReadThreadsOutputThreadRef>

export type GetReadThreadsError = 'PermissionError' | 'ValidationError'

const operationGetReadThreads: QueryRef<
  GetReadThreadsInput,
  GetReadThreadsOutput,
  GetReadThreadsError
> = {
  id: 'get_read_threads',
  owner: 'mail',
  kind: 'query',
  publicName: 'threads.read',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.get_read_threads',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_read_threads'),
}

export type MoveMailsInput = {
  account: string
  ids: Array<string>
  mailbox: string
  clear_junk?: boolean
}

export type MoveMailsOutput = null

export type MoveMailsError = 'PermissionError' | 'ValidationError'

const operationMoveMails: MutationRef<MoveMailsInput, MoveMailsOutput, MoveMailsError> = {
  id: 'move_mails',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.move',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.move_mails',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('move_mails'),
}

export type FileMailsInputShownFolder = {
  mailbox: string
  mailbox_id: string
  mailbox_name: string
}

export type FileMailsInput = {
  account: string
  ids: Array<string>
  action: 'archive' | 'unarchive' | 'move' | 'junk' | 'not_junk' | 'trash'
  mailbox?: string | null
  screen_action?: string | null
  leaves?: string | null
  shows?: { [key: string]: Array<FileMailsInputShownFolder> } | null
}

export type FileMailsOutput = { updated: Array<string>; left_inbox: boolean }

export type FileMailsError = 'PermissionError' | 'ValidationError'

const operationFileMails: MutationRef<FileMailsInput, FileMailsOutput, FileMailsError> = {
  id: 'file_mails',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.file',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.file_mails',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('file_mails'),
}

export type AddMailsToMailboxInput = { account: string; ids: Array<string>; mailbox_id: string }

export type AddMailsToMailboxOutput = null

export type AddMailsToMailboxError = 'PermissionError' | 'ValidationError'

const operationAddMailsToMailbox: MutationRef<
  AddMailsToMailboxInput,
  AddMailsToMailboxOutput,
  AddMailsToMailboxError
> = {
  id: 'add_mails_to_mailbox',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.addToFolder',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.add_mails_to_mailbox',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_mails_to_mailbox'),
}

export type RemoveMailsFromMailboxInput = {
  account: string
  ids: Array<string>
  mailbox_id: string
}

export type RemoveMailsFromMailboxOutput = null

export type RemoveMailsFromMailboxError = 'PermissionError' | 'ValidationError'

const operationRemoveMailsFromMailbox: MutationRef<
  RemoveMailsFromMailboxInput,
  RemoveMailsFromMailboxOutput,
  RemoveMailsFromMailboxError
> = {
  id: 'remove_mails_from_mailbox',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.removeFromFolder',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.remove_mails_from_mailbox',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('remove_mails_from_mailbox'),
}

export type SetMailsMailboxesInputMembership = {
  id: string
  mailbox_ids: Array<string>
  junk: number
}

export type SetMailsMailboxesInput = {
  account: string
  mails: Array<SetMailsMailboxesInputMembership>
  screen_action?: string | null
}

export type SetMailsMailboxesOutput = null

export type SetMailsMailboxesError = 'PermissionError' | 'ValidationError'

const operationSetMailsMailboxes: MutationRef<
  SetMailsMailboxesInput,
  SetMailsMailboxesOutput,
  SetMailsMailboxesError
> = {
  id: 'set_mails_mailboxes',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.setFolders',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.set_mails_mailboxes',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('set_mails_mailboxes'),
}

export type SetMailsSpamStatusInput = {
  account: string
  ids: Array<string>
  spam: boolean
  screen_action?: string | null
}

export type SetMailsSpamStatusOutput = Array<string>

export type SetMailsSpamStatusError = 'PermissionError' | 'ValidationError'

const operationSetMailsSpamStatus: MutationRef<
  SetMailsSpamStatusInput,
  SetMailsSpamStatusOutput,
  SetMailsSpamStatusError
> = {
  id: 'set_mails_spam_status',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.spam',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.set_mails_spam_status',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('set_mails_spam_status'),
}

export type EmptyUserMailboxInput = { account: string; mailbox: string }

export type EmptyUserMailboxOutput = null

export type EmptyUserMailboxError = 'PermissionError' | 'ValidationError'

const operationEmptyUserMailbox: MutationRef<
  EmptyUserMailboxInput,
  EmptyUserMailboxOutput,
  EmptyUserMailboxError
> = {
  id: 'empty_user_mailbox',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'mailboxes.empty',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.empty_user_mailbox',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('empty_user_mailbox'),
}

export type AllowScreeningSendersInput = {
  account: string
  from_emails: Array<string>
  destination?: 'inbox' | 'archive' | 'trash'
}

export type AllowScreeningSendersOutput = { [key: string]: Array<string> }

export type AllowScreeningSendersError = 'PermissionError' | 'ValidationError'

const operationAllowScreeningSenders: MutationRef<
  AllowScreeningSendersInput,
  AllowScreeningSendersOutput,
  AllowScreeningSendersError
> = {
  id: 'allow_screening_senders',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'screener.allow',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.allow_screening_senders',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('allow_screening_senders'),
}

export type ScreenOutSendersInput = { account: string; from_emails: Array<string> }

export type ScreenOutSendersOutput = { [key: string]: Array<string> }

export type ScreenOutSendersError = 'PermissionError' | 'ValidationError'

const operationScreenOutSenders: MutationRef<
  ScreenOutSendersInput,
  ScreenOutSendersOutput,
  ScreenOutSendersError
> = {
  id: 'screen_out_senders',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'screener.reject',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.screen_out_senders',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('screen_out_senders'),
}

export type UndoScreeningVerdictInput = {
  account: string
  from_emails: Array<string>
  ids: Array<string>
}

export type UndoScreeningVerdictOutput = null

export type UndoScreeningVerdictError = 'PermissionError' | 'ValidationError'

const operationUndoScreeningVerdict: MutationRef<
  UndoScreeningVerdictInput,
  UndoScreeningVerdictOutput,
  UndoScreeningVerdictError
> = {
  id: 'undo_screening_verdict',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'screener.undo',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.undo_screening_verdict',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('undo_screening_verdict'),
}

export type BlockSendersInput = { account: string; from_emails: Array<string>; ids?: Array<string> }

export type BlockSendersOutput = { inbox: number }

export type BlockSendersError = 'PermissionError' | 'ValidationError'

const operationBlockSenders: MutationRef<BlockSendersInput, BlockSendersOutput, BlockSendersError> =
  {
    id: 'block_senders',
    owner: 'mail',
    kind: 'mutation',
    publicName: 'screening.block',
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.mail.api.mail.block_senders',
    prefix: '/api/suite/mail/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).validatorsOf('block_senders'),
  }

export type JunkSendersInboxMailInput = { account: string; from_emails: Array<string> }

export type JunkSendersInboxMailOutput = Array<string>

export type JunkSendersInboxMailError = 'PermissionError' | 'ValidationError'

const operationJunkSendersInboxMail: MutationRef<
  JunkSendersInboxMailInput,
  JunkSendersInboxMailOutput,
  JunkSendersInboxMailError
> = {
  id: 'junk_senders_inbox_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'screening.junkInbox',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.junk_senders_inbox_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('junk_senders_inbox_mail'),
}

export type GetSubmissionsOutputDeliveryError = { email: string | null; reason: string }

export type GetSubmissionsOutputRecipient = {
  type: 'To' | 'Cc' | 'Bcc'
  email: string
  display_name: string | null
}

export type GetSubmissionsOutputRecipientState = {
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

export type GetSubmissionsOutputSubmission = {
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
  recipients_status: Array<GetSubmissionsOutputRecipientState>
  delivery_errors: Array<GetSubmissionsOutputDeliveryError>
  subject: string | null
  from_name: string | null
  from_email: string | null
  recipients: Array<GetSubmissionsOutputRecipient>
  email_deleted: boolean
}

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

export type GetSubmissionsOutput = { rows: Array<GetSubmissionsOutputSubmission>; total: number }

export type GetSubmissionsError = 'PermissionError' | 'ValidationError'

const operationGetSubmissions: PageRef<
  GetSubmissionsInput,
  GetSubmissionsOutputSubmission,
  GetSubmissionsError,
  GetSubmissionsOutput
> = {
  id: 'get_submissions',
  owner: 'mail',
  kind: 'query',
  publicName: 'scheduled.list',
  envelope: 'message',
  page: { offset: 'start', rows: 'rows', total: 'total' },
  method: 'POST',
  path: '/api/method/suite.mail.api.scheduled.get_submissions',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_submissions'),
}

export type GetScheduledMailOutputDeliveryError = { email: string | null; reason: string }

export type GetScheduledMailOutputRecipient = {
  type: 'To' | 'Cc' | 'Bcc'
  email: string
  display_name: string | null
}

export type GetScheduledMailOutputRecipientState = {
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
  recipients_status: Array<GetScheduledMailOutputRecipientState>
  delivery_errors: Array<GetScheduledMailOutputDeliveryError>
  subject: string | null
  from_name: string | null
  from_email: string | null
  recipients: Array<GetScheduledMailOutputRecipient>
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

export type GetScheduledMailError = 'PermissionError' | 'ValidationError'

const operationGetScheduledMail: QueryRef<
  GetScheduledMailInput,
  GetScheduledMailOutput,
  GetScheduledMailError
> = {
  id: 'get_scheduled_mail',
  owner: 'mail',
  kind: 'query',
  publicName: 'scheduled.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.scheduled.get_scheduled_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('get_scheduled_mail'),
}

export type RescheduleMailInput = { account: string; id: string; send_at: string }

export type RescheduleMailOutput = { id: string | null; send_at: string }

export type RescheduleMailError = 'PermissionError' | 'ValidationError'

const operationRescheduleMail: MutationRef<
  RescheduleMailInput,
  RescheduleMailOutput,
  RescheduleMailError
> = {
  id: 'reschedule_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'scheduled.reschedule',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.scheduled.reschedule_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('reschedule_mail'),
}

export type SendScheduledMailNowInput = { account: string; id: string }

export type SendScheduledMailNowOutput = { id: string | null; thread_id: string | null }

export type SendScheduledMailNowError = 'PermissionError' | 'ValidationError'

const operationSendScheduledMailNow: MutationRef<
  SendScheduledMailNowInput,
  SendScheduledMailNowOutput,
  SendScheduledMailNowError
> = {
  id: 'send_scheduled_mail_now',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'scheduled.sendNow',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.scheduled.send_scheduled_mail_now',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('send_scheduled_mail_now'),
}

export type CancelScheduledMailInput = { account: string; id: string }

export type CancelScheduledMailOutput = { id: string | null }

export type CancelScheduledMailError = 'PermissionError' | 'ValidationError'

const operationCancelScheduledMail: MutationRef<
  CancelScheduledMailInput,
  CancelScheduledMailOutput,
  CancelScheduledMailError
> = {
  id: 'cancel_scheduled_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'scheduled.cancel',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.scheduled.cancel_scheduled_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('cancel_scheduled_mail'),
}

export type RetryFailedMailInput = { account: string; id: string }

export type RetryFailedMailOutput = { id: string | null }

export type RetryFailedMailError = 'PermissionError' | 'ValidationError'

const operationRetryFailedMail: MutationRef<
  RetryFailedMailInput,
  RetryFailedMailOutput,
  RetryFailedMailError
> = {
  id: 'retry_failed_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'scheduled.retry',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.scheduled.retry_failed_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('retry_failed_mail'),
}

export type DismissFailedMailInput = { account: string; id: string }

export type DismissFailedMailOutput = null

export type DismissFailedMailError = 'PermissionError' | 'ValidationError'

const operationDismissFailedMail: MutationRef<
  DismissFailedMailInput,
  DismissFailedMailOutput,
  DismissFailedMailError
> = {
  id: 'dismiss_failed_mail',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'scheduled.dismiss',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.api.scheduled.dismiss_failed_mail',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('dismiss_failed_mail'),
}

export type DeleteMessagesInput = { names: Array<string> }

export type DeleteMessagesOutput = null

export type DeleteMessagesError = never

const operationDeleteMessages: MutationRef<
  DeleteMessagesInput,
  DeleteMessagesOutput,
  DeleteMessagesError
> = {
  id: 'delete_messages',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'messages.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.mail_message.mail_message.bulk_delete',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('delete_messages'),
}

export type FetchMailAsEmlInput = { name: string }

export type FetchMailAsEmlOutput = Blob

export type FetchMailAsEmlError = never

const operationFetchMailAsEml: QueryRef<
  FetchMailAsEmlInput,
  FetchMailAsEmlOutput,
  FetchMailAsEmlError
> = {
  id: 'fetch_mail_as_eml',
  owner: 'mail',
  kind: 'query',
  publicName: 'messages.download',
  bytes: true,
  method: 'POST',
  path: '/api/method/suite.mail.api.mail.fetch_mail_as_eml',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).validatorsOf('fetch_mail_as_eml'),
}

export type FetchPushSubscriptionsOutputSubscription = {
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

export type FetchPushSubscriptionsInput = { user: string; page?: number; limit?: number }

export type FetchPushSubscriptionsOutput = Array<FetchPushSubscriptionsOutputSubscription>

export type FetchPushSubscriptionsError = 'PermissionError' | 'ValidationError'

const operationFetchPushSubscriptions: QueryRef<
  FetchPushSubscriptionsInput,
  FetchPushSubscriptionsOutput,
  FetchPushSubscriptionsError
> = {
  id: 'fetch_push_subscriptions',
  owner: 'mail',
  kind: 'query',
  publicName: 'push.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.push_subscription.push_subscription.fetch_push_subscriptions',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('fetch_push_subscriptions'),
}

export type AddPushSubscriptionInput = {
  user: string
  device_client_id?: string | null
  url?: string | null
  types?: Array<string> | null
}

export type AddPushSubscriptionOutput = string

export type AddPushSubscriptionError = 'PermissionError' | 'ValidationError'

const operationAddPushSubscription: MutationRef<
  AddPushSubscriptionInput,
  AddPushSubscriptionOutput,
  AddPushSubscriptionError
> = {
  id: 'add_push_subscription',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'push.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.push_subscription.push_subscription.add_push_subscription',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('add_push_subscription'),
}

export type RenewPushSubscriptionInput = { user: string; id: string }

export type RenewPushSubscriptionOutput = null

export type RenewPushSubscriptionError = 'PermissionError' | 'ValidationError'

const operationRenewPushSubscription: MutationRef<
  RenewPushSubscriptionInput,
  RenewPushSubscriptionOutput,
  RenewPushSubscriptionError
> = {
  id: 'renew_push_subscription',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'push.renew',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.push_subscription.push_subscription.renew_push_subscription',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('renew_push_subscription'),
}

export type DeletePushSubscriptionsInput = { names: Array<string> }

export type DeletePushSubscriptionsOutput = null

export type DeletePushSubscriptionsError = 'PermissionError' | 'ValidationError'

const operationDeletePushSubscriptions: MutationRef<
  DeletePushSubscriptionsInput,
  DeletePushSubscriptionsOutput,
  DeletePushSubscriptionsError
> = {
  id: 'delete_push_subscriptions',
  owner: 'mail',
  kind: 'mutation',
  publicName: 'push.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.mail.doctype.push_subscription.push_subscription.bulk_delete',
  prefix: '/api/suite/mail/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).validatorsOf('delete_push_subscriptions'),
}

export const api = {
  inbox: {
    summary: operationInboxSummary,
    unreadCount: operationGetAllInboxUnreadCount,
  },
  public: {
    accountRequest: operationGetAccountRequest,
    accountOptions: operationGetAccountSetupOptions,
    createAccount: operationCreateAccount,
    branding: operationGetBranding,
    signupSettings: operationGetSignupSettings,
    signupDomains: operationGetSignupDomains,
    checkEmail: operationValidateEmailAssigned,
    signup: operationSignup,
    resendCode: operationResendOtp,
    verifyCode: operationVerifyOtp,
    sendResetLink: operationSendResetPasswordLink,
    resetAccount: operationGetUserForResetPasswordKey,
  },
  settings: {
    regional: operationRegionalPreferences,
    updateRegional: operationUpdateRegionalPreferences,
    credentials: operationCredentials,
    updateCredentials: operationUpdateCredentials,
    updatePreferences: operationUpdatePreferences,
    account: operationAccountPreferences,
    updateAccount: operationUpdateAccountPreferences,
    clientConfig: operationGetMailClientConfig,
    quota: operationGetQuota,
  },
  mailboxes: {
    subscribe: operationSubscribeMailbox,
    list: operationGetMailboxes,
    create: operationCreateMailbox,
    update: operationUpdateMailbox,
    delete: operationDeleteMailbox,
    empty: operationEmptyUserMailbox,
  },
  accountImports: {
    list: operationGetAccountImports,
    history: operationGetAccountImportHistory,
    start: operationStartAccountImport,
    signIn: operationBeginAccountImportSignIn,
    uploads: {
      create: operationOpenAccountImportUpload,
      chunk: operationUploadAccountImportChunk,
    },
    resume: operationResumeAccountImport,
    cancel: operationCancelAccountImport,
  },
  accountExports: {
    list: operationGetAccountExports,
    history: operationGetAccountExportHistory,
    start: operationStartAccountExport,
    cancel: operationCancelAccountExport,
    download: operationDownloadAccountExport,
  },
  identities: {
    save: operationSaveIdentity,
    list: operationGetIdentities,
    setSignature: operationSetSignature,
    create: operationAddIdentity,
    delete: operationDeleteIdentityNames,
  },
  signatures: {
    list: operationSignatures,
    create: operationCreateSignature,
    update: operationUpdateSignature,
    delete: operationDeleteSignature,
  },
  admin: {
    invites: {
      get: operationInvite,
      update: operationUpdateInvite,
      send: operationSendInvite,
      list: operationGetAccountRequests,
    },
    domains: {
      list: operationGetDomains,
      create: operationAddDomain,
      delete: operationDeleteDomain,
      get: operationGetDomain,
      dnsCsv: operationGetDomainDnsCsv,
      dnsJson: operationGetDomainDnsJson,
      dnsZone: operationGetDomainDnsZone,
      ownershipRecord: operationGetDomainOwnershipRecord,
      enabled: operationGetEnabledDomains,
      setEnabled: operationSetDomainEnabled,
      update: operationUpdateDomain,
      verify: operationVerifyDomain,
    },
    members: {
      list: operationGetMembers,
      create: operationAddMember,
      addEmail: operationAddMemberEmail,
      changePassword: operationChangeMemberPassword,
      convertToGroup: operationConvertMemberToGroup,
      deleteAccountRequests: operationDeleteAccountRequests,
      removeFailedCreation: operationRemoveFailedCreation,
      retryCreation: operationRetryAccountCreation,
      delete: operationDeleteMembers,
      disable: operationDisableMembers,
      enable: operationEnableMembers,
      options: operationGetAccountOptions,
      accounts: operationGetAccounts,
      get: operationGetMember,
      removeEmail: operationRemoveMemberEmail,
      setEmailEnabled: operationSetMemberEmailEnabled,
      setReceivingEnabled: operationSetMemberReceivingEnabled,
      update: operationUpdateMember,
    },
    groups: {
      list: operationGetGroups,
      create: operationAddGroup,
      addEmail: operationAddGroupEmail,
      addMembers: operationAddGroupMembers,
      addMemberToGroups: operationAddMemberToGroups,
      convertToAccount: operationConvertGroupToMember,
      delete: operationDeleteGroups,
      get: operationGetGroup,
      removeEmail: operationRemoveGroupEmail,
      removeMember: operationRemoveGroupMember,
      removeMemberFromGroup: operationRemoveMemberFromGroup,
      setEmailEnabled: operationSetGroupEmailEnabled,
      setReceivingEnabled: operationSetGroupReceivingEnabled,
      update: operationUpdateGroup,
    },
    mailingLists: {
      list: operationGetMailingLists,
      create: operationAddMailingList,
      addEmail: operationAddMailingListEmail,
      addRecipients: operationAddMailingListRecipients,
      addMemberToMailingLists: operationAddMemberToMailingLists,
      delete: operationDeleteMailingLists,
      get: operationGetMailingList,
      removeEmail: operationRemoveMailingListEmail,
      removeRecipient: operationRemoveMailingListRecipient,
      removeMemberFromMailingList: operationRemoveMemberFromMailingList,
      setEmailEnabled: operationSetMailingListEmailEnabled,
      update: operationUpdateMailingList,
    },
    recipients: {
      list: operationGetMailingListRecipients,
    },
    dmarc: {
      list: operationGetDmarcReports,
      get: operationGetDmarcReport,
      summary: operationGetDmarcSummary,
    },
    tls: {
      list: operationGetTlsReports,
      get: operationGetTlsReport,
      summary: operationGetTlsSummary,
    },
    credentials: {
      list: operationGetMemberCredentials,
      create: operationCreateMemberCredential,
      revoke: operationRevokeMemberCredential,
      renewSuiteLogin: operationRenewMemberSuiteLogin,
    },
    overview: {
      get: operationGetOverview,
    },
  },
  contacts: {
    get: operationContact,
    update: operationUpdateContact,
    suggest: operationGetEmailSuggestions,
    list: operationGetContactCards,
    emails: operationGetContacts,
    create: operationAddContactCard,
    delete: operationDeleteContactCards,
    addToBook: operationContactCardAddToAddressBook,
    removeFromBook: operationContactCardRemoveFromAddressBook,
  },
  addressBooks: {
    get: operationBook,
    update: operationUpdateBook,
    list: operationGetAddressBooks,
    contactCount: operationGetAddressBookContactCount,
    create: operationAddAddressBook,
    delete: operationDeleteAddressBooks,
  },
  push: {
    picture: operationNotificationPicture,
    list: operationFetchPushSubscriptions,
    create: operationAddPushSubscription,
    renew: operationRenewPushSubscription,
    delete: operationDeletePushSubscriptions,
  },
  account: {
    get: operationGetUserInfo,
  },
  unified: {
    folders: operationGetUnifiedFolders,
    threads: operationGetUnifiedThreads,
    tabCounts: operationGetUnifiedTabCounts,
  },
  participantIdentities: {
    list: operationGetParticipantIdentities,
    create: operationAddParticipantIdentity,
    update: operationUpdateParticipantIdentity,
    delete: operationDeleteParticipantIdentities,
  },
  screening: {
    list: operationGetScreenedAddresses,
    global: operationGetGlobalScreenedAddresses,
    set: operationScreenEmailAddresses,
    remove: operationUnscreenEmailAddresses,
    setAddress: operationScreenEmailAddress,
    block: operationBlockSenders,
    junkInbox: operationJunkSendersInboxMail,
  },
  sieve: {
    list: operationGetSieveScripts,
    create: operationCreateSieveScript,
    update: operationUpdateSieveScript,
    delete: operationDeleteSieveScript,
    createAutomation: operationCreateAutomationScript,
    rebuildAutomation: operationRebuildAutomationScriptForAccount,
  },
  attachments: {
    fromDrive: operationAttachDriveFiles,
    download: operationFetchAttachment,
    zip: operationFetchAttachmentsAsZip,
  },
  changes: {
    sync: operationSyncChanges,
  },
  calendar: {
    clientConfig: operationGetCalendarClientConfig,
  },
  messages: {
    recentFrom: operationGetRecentThreadsFrom,
    clearList: operationClearList,
    read: operationReadMessages,
    search: operationSearchMails,
    junkAndTrashCount: operationCountJunkAndTrashMatches,
    mime: operationGetMimeMessage,
    unsubscribeOptions: operationGetUnsubscribeOptions,
    unsubscribe: operationUnsubscribeMail,
    deliveryStatus: operationGetDeliveryStatus,
    create: operationCreateMail,
    react: operationReact,
    updateDraft: operationUpdateDraftMail,
    deleteDraft: operationDeleteMail,
    flag: operationSetFlagged,
    pin: operationPinMails,
    snooze: operationSnoozeMails,
    unsnooze: operationUnsnoozeMails,
    remindIfNoReply: operationRemindIfNoReply,
    cancelReplyReminder: operationCancelReplyReminder,
    replyReminder: operationGetReplyReminder,
    dismissReturned: operationDismissReturnedMail,
    restoreReturned: operationRestoreReturnedMail,
    seen: operationSetMailsSeen,
    move: operationMoveMails,
    file: operationFileMails,
    addToFolder: operationAddMailsToMailbox,
    removeFromFolder: operationRemoveMailsFromMailbox,
    setFolders: operationSetMailsMailboxes,
    spam: operationSetMailsSpamStatus,
    delete: operationDeleteMessages,
    download: operationFetchMailAsEml,
  },
  vacation: {
    get: operationGetVacationResponse,
    update: operationUpdateVacationResponse,
  },
  credentials: {
    list: operationGetOwnCredentials,
    create: operationCreateOwnCredential,
    revoke: operationRevokeOwnCredential,
  },
  threads: {
    list: operationGetThreads,
    open: operationOpenConversation,
    read: operationGetReadThreads,
  },
  tabs: {
    counts: operationGetTabCounts,
  },
  conversations: {
    act: operationActOnConversations,
    undo: operationUndoConversationAction,
    progress: operationGetConversationActionProgress,
  },
  screener: {
    allow: operationAllowScreeningSenders,
    reject: operationScreenOutSenders,
    undo: operationUndoScreeningVerdict,
  },
  scheduled: {
    list: operationGetSubmissions,
    get: operationGetScheduledMail,
    reschedule: operationRescheduleMail,
    sendNow: operationSendScheduledMailNow,
    cancel: operationCancelScheduledMail,
    retry: operationRetryFailedMail,
    dismiss: operationDismissFailedMail,
  },
} as const
