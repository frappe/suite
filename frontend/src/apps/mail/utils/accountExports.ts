import { api, type OutputOf } from '@/api'
import { formatBytes } from '@/apps/mail/utils'
import { formatSystemDateTime } from '@/apps/mail/utils/datetime'
import { translate as __ } from '@/platform/translation'
import { buildUrl } from '@/platform/transport'

export type AccountExport = OutputOf<typeof api.mail.accountExports.start>
export type Content = AccountExport['contents'][number]
export type MailFormat = AccountExport['mail_format']
type Failure = Exclude<AccountExport['failure'], ''>

export const CONTENT_OPTIONS: { label: string; value: Content }[] = [
  { label: __('Mail'), value: 'Mail' },
  { label: __('Calendars'), value: 'Calendars' },
  { label: __('Contacts'), value: 'Contacts' },
  { label: __('Filters'), value: 'Filters' },
]

export const MAIL_FORMAT_OPTIONS: { label: string; value: MailFormat }[] = [
  { label: 'Maildir', value: 'Maildir' },
  { label: 'mbox', value: 'mbox' },
]

const COUNTED: Record<Content, (row: AccountExport) => string> = {
  Mail: ({ messages }) =>
    messages === 1 ? __('1 message') : __('{0} messages', [messages.toLocaleString()]),
  Calendars: ({ events }) =>
    events === 1 ? __('1 event') : __('{0} events', [events.toLocaleString()]),
  Contacts: ({ contacts }) =>
    contacts === 1 ? __('1 contact') : __('{0} contacts', [contacts.toLocaleString()]),
  Filters: ({ filters }) =>
    filters === 1 ? __('1 filter') : __('{0} filters', [filters.toLocaleString()]),
}

const SUMMARIES: Record<Failure, () => string> = {
  'Timed Out': () => __('The export ran out of time'),
  'No Room': () => __('Suite doesn’t have space to finish this export'),
  Unexpected: () => __('The export stopped'),
}

const NEXT: Record<Failure, () => string> = {
  'Timed Out': () => __('Start a new export to try again, perhaps with less in it.'),
  'No Room': () => __('Start a new export later to try again.'),
  Unexpected: () => __('Start a new export to try again.'),
}

const RETRIED: Record<Failure, () => string> = {
  'Timed Out': () => __('Suite will carry on in a few minutes.'),
  'No Room': () => __('Suite will try again in about an hour.'),
  Unexpected: () => __('Suite will try again in a few minutes.'),
}

export const isUnderWay = (row: Pick<AccountExport, 'status'>) =>
  row.status === 'Queued' || row.status === 'In Progress'

export const getDownloadUrl = (name: string) => buildUrl(api.mail.accountExports.download, { name })

export function joinList(parts: readonly string[]) {
  if (!parts.length) return ''
  return parts.reduce((list, part, index) =>
    index === parts.length - 1 ? __('{0} and {1}', [list, part]) : __('{0}, {1}', [list, part]),
  )
}

export function describeContents(row: Pick<AccountExport, 'contents' | 'mail_format'>) {
  return joinList(
    CONTENT_OPTIONS.flatMap((option) => {
      if (!row.contents.includes(option.value)) return []
      return option.value === 'Mail' ? __('Mail as {0}', [row.mail_format]) : option.label
    }),
  )
}

export function describeProgress(row: AccountExport, account: string) {
  if (row.stage === 'Reading')
    return {
      step: __('Step 1 of 2: reading {0}.', [account]),
      detail: row.messages_found
        ? __('{0} of {1} messages read', [
            row.messages_read.toLocaleString(),
            row.messages_found.toLocaleString(),
          ])
        : '',
    }
  if (row.stage === 'Packing')
    return { step: __('Step 2 of 2: packing the .zip file.'), detail: '' }
  return { step: __('Your export is waiting to start.'), detail: '' }
}

export function describeFailure(row: AccountExport) {
  if (row.status !== 'Failed' || !row.failure) return ''
  const next = row.retries_left ? RETRIED[row.failure] : NEXT[row.failure]
  return __('{0}. {1}', [SUMMARIES[row.failure](), next()])
}

export function describeResult(row: AccountExport) {
  if (row.status === 'Queued') return __('Waiting to start')
  if (row.status === 'In Progress') return `${row.progress}%`
  if (row.status === 'Failed') return describeFailedResult(row)
  if (row.status === 'Cancelled') return __('Cancelled before it was ready')
  const packed = joinList(row.contents.map((content) => COUNTED[content](row)))
  if (!row.items_failed) return packed
  const failed =
    row.items_failed === 1
      ? __('1 item couldn’t be read')
      : __('{0} items couldn’t be read', [row.items_failed.toLocaleString()])
  return __('{0}. {1}', [packed, failed])
}

function describeFailedResult(row: AccountExport) {
  if (!row.failure) return ''
  const summary = SUMMARIES[row.failure]()
  return row.retries_left ? __('{0}. {1}', [summary, RETRIED[row.failure]()]) : summary
}

export function describeDownload(row: AccountExport) {
  if (row.status !== 'Completed') return ''
  if (!row.is_downloadable) return __('No longer available to download')
  const until = formatSystemDateTime(row.expires_at, 'MMM D, YYYY')
  return until
    ? __('{0}. Available until {1}', [formatBytes(row.size), until])
    : formatBytes(row.size)
}
