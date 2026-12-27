import { translate as __ } from '@/platform/translation'

const LABELS = {
  Draft: () => __('Draft'),
  Queued: () => __('Queued'),
  'In Progress': () => __('In progress'),
  Completed: () => __('Completed'),
  Failed: () => __('Failed'),
  Cancelled: () => __('Cancelled'),
}

const isKnown = (status: string): status is keyof typeof LABELS => status in LABELS

export const statusLabel = (status: string) => (isKnown(status) ? LABELS[status]() : status)

export function statusOptions<Status extends string>(statuses: readonly Status[]) {
  return [
    { label: __('All statuses'), value: 'All' as const },
    ...statuses.map((status) => ({ label: statusLabel(status), value: status })),
  ]
}
