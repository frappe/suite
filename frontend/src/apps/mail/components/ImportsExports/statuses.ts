import { translate as __ } from '@/platform/translation'

const LABELS = {
  Queued: () => __('Queued'),
  'In Progress': () => __('In progress'),
  Completed: () => __('Completed'),
  Failed: () => __('Failed'),
  Cancelled: () => __('Cancelled'),
}

const isKnown = (status: string): status is keyof typeof LABELS => status in LABELS

export const statusLabel = (status: string) => (isKnown(status) ? LABELS[status]() : status)

const THEMES = {
  Queued: 'blue',
  'In Progress': 'amber',
  Completed: 'green',
  Failed: 'red',
  Cancelled: 'gray',
} as const

export const statusTheme = (status: string) => (isKnown(status) ? THEMES[status] : 'gray')

export function statusOptions<Status extends string>(statuses: readonly Status[]) {
  return [
    { label: __('All statuses'), value: 'All' as const },
    ...statuses.map((status) => ({ label: statusLabel(status), value: status })),
  ]
}
