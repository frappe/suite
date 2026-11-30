export { searchKey, useRecentSearches, type RecentSearch } from './recentSearches'

export const searchChip = (on: boolean) => ({
  size: 'md' as const,
  variant: on ? ('subtle' as const) : ('outline' as const),
  class: ['shrink-0 rounded-4', { 'border border-transparent !bg-surface-gray-3': on }],
})

export type DateMode = 'before' | 'between' | 'after'

export interface HeldDates {
  mode: DateMode
  from: string
  to: string
  single: string
}
