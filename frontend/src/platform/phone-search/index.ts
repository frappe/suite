// The pieces of a phone app's search screen that are no one app's: the round field at the top, the
// chips under it, the searches run last, and the month a date range is picked on. Each app keeps
// what its search asks (Mail's folders and people, Calendar's calendars) and how its route holds it.
export { searchKey, useRecentSearches, type RecentSearch } from './recentSearches'

/** A chip of a phone's search, as a Button's props: outlined, and filled while it is on. */
export const searchChip = (on: boolean) => ({
  size: 'md' as const,
  variant: on ? ('subtle' as const) : ('outline' as const),
  class: ['shrink-0 rounded-4', { 'border border-transparent !bg-surface-gray-3': on }],
})

/** Which side of a day a date search is on, or between two. */
export type DateMode = 'before' | 'between' | 'after'

/**
 * Dates as the date sheet holds them, each `YYYY-MM-DD`: between, its first and last days, both
 * in; before or after, the one day, itself out.
 */
export interface HeldDates {
  mode: DateMode
  from: string
  to: string
  single: string
}
