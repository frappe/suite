export const EXCHANGE_KINDS = {
  mail: {
    doctype: 'Mail Exchange',
    detailRoute: 'mail-exchange',
    deskPath: 'mail-exchange',
    label: () => __('Mail'),
    title: (operation: string) => __('Mail {0}', [__(operation)]),
  },
  contacts: {
    doctype: 'Contacts Exchange',
    detailRoute: 'mail-contacts-exchange',
    deskPath: 'contacts-exchange',
    label: () => __('Contacts'),
    title: (operation: string) => __('Contacts {0}', [__(operation)]),
  },
  calendar: {
    doctype: 'Calendar Exchange',
    detailRoute: 'mail-calendar-exchange',
    deskPath: 'calendar-exchange',
    label: () => __('Calendar'),
    title: (operation: string) => __('Calendar {0}', [__(operation)]),
  },
} as const

export type ExchangeKind = keyof typeof EXCHANGE_KINDS

export const EXCHANGE_KIND_NAMES: readonly ExchangeKind[] = ['mail', 'contacts', 'calendar']

export function isExchangeKind(value: unknown): value is ExchangeKind {
  return EXCHANGE_KIND_NAMES.some((kind) => kind === value)
}

export function exportHistoryRoute(kind: ExchangeKind) {
  return { name: 'mail-imports-exports', query: { tab: 'export', kind } }
}
