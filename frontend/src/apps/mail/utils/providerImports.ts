import { api, type OutputOf } from '@/api'
import { translate as __ } from '@/platform/translation'

export type ProviderImport = OutputOf<typeof api.mail.providerImports.start>
type Result = ProviderImport['results'][number]
type Holder = Extract<Result['type'], 'Mailboxes' | 'Calendars' | 'Address books'>
type Item = Exclude<Result['type'], Holder>

export const SOURCE_OPTIONS: { label: string; value: ProviderImport['source'] }[] = [
  { label: __('Mail'), value: 'IMAP' },
  { label: __('Calendars'), value: 'CalDAV' },
  { label: __('Contacts'), value: 'CardDAV' },
  { label: __('Filters'), value: 'ManageSieve' },
  { label: __('A Maildir archive'), value: 'Maildir' },
  { label: __('A Google Takeout archive'), value: 'Takeout' },
]

const COUNTED: Record<Item, (count: number) => string> = {
  Emails: (count) => (count === 1 ? __('1 message') : __('{0} messages', [count.toLocaleString()])),
  'Calendar events': (count) =>
    count === 1 ? __('1 event') : __('{0} events', [count.toLocaleString()]),
  'Contact cards': (count) =>
    count === 1 ? __('1 contact') : __('{0} contacts', [count.toLocaleString()]),
  'Sieve scripts': (count) =>
    count === 1 ? __('1 filter') : __('{0} filters', [count.toLocaleString()]),
}

export function broughtItems(row: Pick<ProviderImport, 'results'>) {
  return row.results.filter((result): result is Result & { type: Item } => result.type in COUNTED)
}

export function countedItems(row: Pick<ProviderImport, 'results'>, count: 'copied' | 'failed') {
  const parts = broughtItems(row)
    .filter((result) => result[count] > 0)
    .map((result) => COUNTED[result.type](result[count]))
  return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(parts)
}
