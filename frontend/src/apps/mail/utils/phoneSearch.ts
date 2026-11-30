import dayjs from '@/apps/mail/utils/dayjs'
import { translate as __ } from '@/platform/translation'

const DAY = 'YYYY-MM-DD'

export const searchDatePresets = (today = dayjs()) => [
  { label: __('Older than a week'), before: today.subtract(1, 'week').format(DAY) },
  { label: __('Older than a month'), before: today.subtract(1, 'month').format(DAY) },
  { label: __('Older than a year'), before: today.subtract(1, 'year').format(DAY) },
]

export const dateRangeQuery = (from: string, to: string) => ({
  after: from || undefined,
  before: to ? dayjs(to).add(1, 'day').format(DAY) : undefined,
})

export const dateRangeDays = (query: { after?: string; before?: string }) => ({
  from: query.after ?? '',
  to: query.before ? dayjs(query.before).subtract(1, 'day').format(DAY) : '',
})

export const singleDayQuery = (side: 'before' | 'after', day: string) =>
  side === 'before' ? { before: day } : { after: dayjs(day).add(1, 'day').format(DAY) }

export const heldDates = (query: { after?: string; before?: string }) => {
  const { from, to } = dateRangeDays(query)
  if (from && to) return { mode: 'between' as const, from, to, single: '' }
  if (query.before) return { mode: 'before' as const, from: '', to: '', single: query.before }
  if (query.after) {
    const single = dayjs(query.after).subtract(1, 'day').format(DAY)
    return { mode: 'after' as const, from: '', to: '', single }
  }
  return { mode: 'between' as const, from: '', to: '', single: '' }
}

export const dateRangeLabel = (query: { after?: string; before?: string }, today = dayjs()) => {
  const held = heldDates(query)
  const day = (date: string) =>
    dayjs(date).format(dayjs(date).year() === today.year() ? 'D MMM' : 'D MMM YYYY')
  if (held.mode === 'between')
    return held.from === held.to ? day(held.from) : `${day(held.from)} – ${day(held.to)}`
  return held.mode === 'before'
    ? __('Before {0}', [day(held.single)])
    : __('After {0}', [day(held.single)])
}

export const searchChip = (on: boolean) => ({
  size: 'md' as const,
  variant: on ? ('subtle' as const) : ('outline' as const),
  class: ['shrink-0 rounded-4', { 'border border-transparent !bg-surface-gray-3': on }],
})

const OPERATORS = new Map([
  ['inMailbox', 'in'],
  ['from', 'from'],
  ['to', 'to'],
  ['cc', 'cc'],
  ['bcc', 'bcc'],
  ['with', 'with'],
  ['subject', 'subject'],
  ['after', 'after'],
  ['before', 'before'],
])

export const searchLabel = (query: Record<string, string>, folderName: (id: string) => string) => {
  const parts = [query.text ?? '']
  for (const [key, value] of Object.entries(query)) {
    if (key === 'inMailbox') parts.push(`in:${folderName(value)}`)
    else if (OPERATORS.has(key)) parts.push(`${OPERATORS.get(key)}:${value}`)
    else if (key === 'isRead') parts.push(value === 'true' ? 'is:read' : 'is:unread')
    else if (key === 'hasAttachment')
      parts.push(value === 'true' ? 'has:attachments' : 'has:no-attachments')
  }
  return parts.filter(Boolean).join(' · ')
}
