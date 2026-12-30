import { api, type OutputOf } from '@/api'
import { translate as __ } from '@/platform/translation'

export type AccountImport = OutputOf<typeof api.mail.accountImports.start>
type Kind = AccountImport['source']
type Authentication = AccountImport['authentication']
type Provider = AccountImport['provider']
type Result = AccountImport['results'][number]
type Holder = Extract<Result['type'], 'Mailboxes' | 'Calendars' | 'Address books'>
type Item = Exclude<Result['type'], Holder>
type Next = { retried: string; resumed: string; restarted: string }

export const SOURCE_OPTIONS: { label: string; value: Kind }[] = [
  { label: __('Mail'), value: 'IMAP' },
  { label: __('Calendars'), value: 'CalDAV' },
  { label: __('Contacts'), value: 'CardDAV' },
  { label: __('Filters'), value: 'ManageSieve' },
  { label: __('A Maildir archive'), value: 'Maildir' },
  { label: __('A Google Takeout or Suite export'), value: 'Takeout' },
]

const HALFWAY = 50

const carryOn = (): Next => ({
  retried: __('Suite will carry on in a few minutes.'),
  resumed: __('Resume to carry on where it stopped.'),
  restarted: __('Start a new import to carry on: what is already here is skipped.'),
})

const tryAgain = (): Next => ({
  retried: __('Suite will try again in a few minutes.'),
  resumed: __('Resume to try again.'),
  restarted: __('Start a new import to try again: what is already here is skipped.'),
})

const NEXT: Partial<Record<AccountImport['failure'], () => Next>> = {
  Unreachable: tryAgain,
  'No Room': () => ({
    retried: __('It will try again in about an hour.'),
    resumed: __('Resume it later to carry on.'),
    restarted: __('Start a new import later: what is already here is skipped.'),
  }),
}

const COUNTED: Record<Item, (count: number) => string> = {
  Emails: (count) => (count === 1 ? __('1 message') : __('{0} messages', [count.toLocaleString()])),
  'Calendar events': (count) =>
    count === 1 ? __('1 event') : __('{0} events', [count.toLocaleString()]),
  'Contact cards': (count) =>
    count === 1 ? __('1 contact') : __('{0} contacts', [count.toLocaleString()]),
  'Sieve scripts': (count) =>
    count === 1 ? __('1 filter') : __('{0} filters', [count.toLocaleString()]),
}

const READING: Record<Kind, (origin: string) => string> = {
  IMAP: (origin) => __('Step 1 of 2: reading your mail from {0}.', [origin]),
  CalDAV: (origin) => __('Step 1 of 2: reading your calendars from {0}.', [origin]),
  CardDAV: (origin) => __('Step 1 of 2: reading your contacts from {0}.', [origin]),
  ManageSieve: (origin) => __('Step 1 of 2: reading your filters from {0}.', [origin]),
  Maildir: () => __('Step 1 of 2: reading your Maildir archive.'),
  Takeout: () => __('Step 1 of 2: reading your archive.'),
}

const COPYING: Record<Kind, (account: string) => string> = {
  IMAP: (account) => __('Step 2 of 2: copying your mail into {0}.', [account]),
  CalDAV: (account) => __('Step 2 of 2: copying your calendars into {0}.', [account]),
  CardDAV: (account) => __('Step 2 of 2: copying your contacts into {0}.', [account]),
  ManageSieve: (account) => __('Step 2 of 2: copying your filters into {0}.', [account]),
  Maildir: (account) => __('Step 2 of 2: copying your mail into {0}.', [account]),
  Takeout: (account) =>
    __('Step 2 of 2: copying your mail, calendars, contacts and filters into {0}.', [account]),
}

const SUMMARIES: Record<Exclude<AccountImport['failure'], ''>, (row: AccountImport) => string> = {
  'Provider Refused': () => __('Couldn’t sign in'),
  'Address Refused': () => __('Suite can’t reach that server address'),
  Unreachable: () => __('Couldn’t reach the server'),
  'File Refused': () => __('That file can’t be imported'),
  'Timed Out': () => __('The import ran out of time'),
  'No Room': (row) =>
    row.is_upload && row.progress < HALFWAY
      ? __('Suite doesn’t have space to unpack this archive')
      : __('Suite doesn’t have space to finish this import'),
  Incomplete: () => __('Some of it couldn’t be copied'),
  Unexpected: () => __('The import stopped'),
}

export function accountName(
  accounts: readonly { id: string; _name?: string | null }[] | undefined,
  id: string,
) {
  return accounts?.find((account) => account.id === id)?._name || id
}

export function signInLabel(authentication: Authentication, provider: Provider) {
  if (authentication === 'OAuth')
    return provider === 'Other' ? __('OAuth sign-in') : __('Sign in with {0}', [provider])
  if (authentication === 'Access Token') return __('Access token')
  if (authentication === 'Service Account') return __('Service account key')
  return __('App password')
}

export function describeSecret(authentication: Authentication, provider: Provider) {
  if (authentication === 'Access Token')
    return __(
      'A token your provider gave you for this account. It stops working when it runs out: a large account may need a new one to carry on.',
    )
  if (authentication === 'Service Account')
    return __(
      'The JSON key file of a Google Workspace service account that may read mail for the whole domain.',
    )
  if (provider === 'Gmail')
    return __(
      'Not your Google password. Turn on 2-Step Verification, then create an app password in your Google Account under Security.',
    )
  if (provider === 'iCloud')
    return __(
      'Not your Apple Account password. Sign in at account.apple.com, open Sign-In and Security, then App-Specific Passwords.',
    )
  if (provider === 'Yahoo')
    return __(
      'Not your Yahoo password. Open Account Security in your Yahoo account, then Generate app password.',
    )
  return __('A password made for other apps, not the one you sign in with.')
}

export function importOrigin(row: Pick<AccountImport, 'is_upload' | 'provider' | 'email_address'>) {
  if (row.is_upload) return __('Uploaded file')
  return row.provider === 'Other' ? row.email_address : row.provider
}

export function describeProgress(row: AccountImport, account: string) {
  const moved = movedText(row)
  const left = timeLeftText(row)
  return { step: describeStep(row, account), detail: moved ? __('{0}. {1}', [moved, left]) : left }
}

function describeStep(row: AccountImport, account: string) {
  if (row.stage === 'Reading') return READING[row.source](importOrigin(row))
  if (row.stage === 'Copying') return COPYING[row.source](account)
  return __('Your import is waiting to start.')
}

function movedText(row: AccountImport) {
  if (!row.stage) return ''
  if (!row.messages_found)
    return row.source === 'IMAP' && row.stage === 'Reading' ? __('Counting your messages') : ''
  const found = row.messages_found.toLocaleString()
  if (row.stage === 'Reading')
    return __('{0} of {1} messages read', [row.messages_read.toLocaleString(), found])
  return __('{0} of {1} messages copied', [row.messages_written.toLocaleString(), found])
}

function timeLeftText(row: AccountImport) {
  const seconds = row.seconds_left
  if (!row.stage) return ''
  if (seconds == null)
    return row.is_upload
      ? __('A large archive can take hours.')
      : __('A large account can take hours.')
  if (seconds < 60) return __('Less than a minute left in this step.')
  const minutes = Math.round(seconds / 60)
  if (minutes === 1) return __('About a minute left in this step.')
  if (minutes < 90) return __('About {0} minutes left in this step.', [String(minutes)])
  return __('About {0} hours left in this step.', [String(Math.round(minutes / 60))])
}

export function describeFailure(row: AccountImport) {
  if (row.status !== 'Failed') return ''
  if (row.failure === 'Provider Refused') return refusedText(row)
  if (row.failure === 'Address Refused')
    return __(
      'Suite can’t reach that server address. Start a new import with a different server address.',
    )
  if (row.failure === 'File Refused')
    return __(
      'That file can’t be imported. Upload a .zip, .tgz or .tar.gz archive with only files and folders inside.',
    )
  if (row.failure === 'Incomplete') return incompleteText(row)
  return __('{0}. {1}', [summarizeFailure(row), nextText(row, (NEXT[row.failure] ?? carryOn)())])
}

export function summarizeFailure(row: AccountImport) {
  return row.failure ? SUMMARIES[row.failure](row) : ''
}

export function describeResult(row: AccountImport) {
  if (row.status === 'Queued') return __('Waiting to start')
  if (row.status === 'In Progress') return progressText(row)
  const copied = countedItems(row, 'copied')
  if (row.status === 'Failed') {
    const failed = row.failure === 'Incomplete' ? countedItems(row, 'failed') : ''
    const reason = failed ? __('{0} couldn’t be copied', [failed]) : summarizeFailure(row)
    return copied ? __('{0} copied. {1}.', [copied, reason]) : reason
  }
  if (copied) return __('{0} copied', [copied])
  if (row.status === 'Completed') return __('Nothing new')
  return __('Cancelled before anything was copied')
}

function progressText(row: AccountImport) {
  return row.stage && row.messages_found ? movedText(row) : `${row.progress}%`
}

function refusedText(row: AccountImport) {
  if (row.authentication === 'OAuth')
    return __('Couldn’t sign in as {0}. Start a new import and sign in again.', [row.email_address])
  if (row.authentication === 'Access Token')
    return __('Couldn’t sign in as {0}. The access token may have run out: enter a new one.', [
      row.email_address,
    ])
  if (row.authentication === 'Service Account')
    return __(
      'Couldn’t sign in as {0}. Check the key, and that the service account may read this mailbox.',
      [row.email_address],
    )
  if (row.source === 'IMAP')
    return __(
      'Couldn’t sign in as {0}. Check the app password, and that IMAP is turned on for the account.',
      [row.email_address],
    )
  return __('Couldn’t sign in as {0}. Check the app password.', [row.email_address])
}

function incompleteText(row: AccountImport) {
  const next = nextText(row, tryAgain())
  const failed = countedItems(row, 'failed')
  if (!failed) return __('Some of it couldn’t be copied. {0}', [next])
  return __('{0} couldn’t be copied. {1}', [failed, next])
}

function nextText(row: AccountImport, next: Next) {
  if (row.retries_left) return next.retried
  return row.can_resume ? next.resumed : next.restarted
}

function countedItems(row: Pick<AccountImport, 'results'>, count: 'copied' | 'failed') {
  const parts = row.results
    .filter((result): result is Result & { type: Item } => result.type in COUNTED)
    .filter((result) => result[count] > 0)
    .map((result) => COUNTED[result.type](result[count]))
  if (!parts.length) return ''
  return parts.reduce((list, part, index) =>
    index === parts.length - 1 ? __('{0} and {1}', [list, part]) : __('{0}, {1}', [list, part]),
  )
}
