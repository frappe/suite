export const EXCHANGE_KINDS = {
  mail: {
    doctype: 'Mail Exchange',
    listRoute: 'mail-exchanges',
    detailRoute: 'mail-exchange',
    deskPath: 'mail-exchange',
    listLabel: () => __('Mail Exchanges'),
    emptyLabel: () => __('No mail exchanges found.'),
    title: (operation: string) => __('Mail {0}', [__(operation)]),
    icons: { Import: 'lucide-hard-drive-download', Export: 'lucide-hard-drive-upload' },
  },
  contacts: {
    doctype: 'Contacts Exchange',
    listRoute: 'mail-contacts-exchanges',
    detailRoute: 'mail-contacts-exchange',
    deskPath: 'contacts-exchange',
    listLabel: () => __('Contacts Exchanges'),
    emptyLabel: () => __('No contacts exchanges found.'),
    title: (operation: string) => __('Contacts {0}', [__(operation)]),
    icons: { Import: 'lucide-user-plus', Export: 'lucide-users' },
  },
  calendar: {
    doctype: 'Calendar Exchange',
    listRoute: 'mail-calendar-exchanges',
    detailRoute: 'mail-calendar-exchange',
    deskPath: 'calendar-exchange',
    listLabel: () => __('Calendar Exchanges'),
    emptyLabel: () => __('No calendar exchanges found.'),
    title: (operation: string) => __('Calendar {0}', [__(operation)]),
    icons: { Import: 'lucide-calendar-plus', Export: 'lucide-calendar-range' },
  },
} as const

export type ExchangeKind = keyof typeof EXCHANGE_KINDS
