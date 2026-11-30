import { useStorage } from '@vueuse/core'

import { useSession } from '@/platform/session'

export interface RecentSearch {
  text: string
  filters: Record<string, string>
  /** The search as its row reads. */
  label: string
  /** When it was last run. */
  at: number
}

// Five, since on a phone they are the whole of an empty page. In the browser, as a convenience of
// the device someone searches from, and not worth a round trip on every opening.
const KEPT = 5

// A remembered search is known by what it asked, the words and the filters, which is what makes a
// repeat a repeat. Not by `at`: two searches run in the same millisecond share one.
export const searchKey = (entry: Pick<RecentSearch, 'text' | 'filters'>) =>
  `${entry.text}\u0000${JSON.stringify(entry.filters)}`

/**
 * The searches the reader ran last, kept under `storageKey`. Under the user's name too, since a
 * browser is shared more often than a search is: what one person looked for is not the next
 * person's to see.
 */
export const useRecentSearches = <T extends RecentSearch>(storageKey: string) => {
  // Read as the user changes, so a sign-in as someone else reads their own list.
  const { user } = useSession()
  const recentSearches = useStorage<T[]>(() => `${storageKey}:${user.value?.id ?? 'guest'}`, [])

  /** Keeps a search as the most recent, dropping an earlier copy of the same one. */
  const rememberSearch = (search: Omit<T, 'at'>) => {
    if (!search.text && !Object.keys(search.filters).length) return
    const key = searchKey(search)
    recentSearches.value = [
      // SAFETY: `search` is a T without its `at`, which is put back here.
      { ...search, at: Date.now() } as T,
      ...recentSearches.value.filter((entry) => searchKey(entry) !== key),
    ].slice(0, KEPT)
  }

  const forgetSearch = (search: Pick<RecentSearch, 'text' | 'filters'>) => {
    const key = searchKey(search)
    recentSearches.value = recentSearches.value.filter((kept) => searchKey(kept) !== key)
  }

  const clearRecentSearches = () => (recentSearches.value = [])

  return { recentSearches, rememberSearch, forgetSearch, clearRecentSearches }
}
