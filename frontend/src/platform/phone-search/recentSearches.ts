import { useStorage } from '@vueuse/core'

import { useSession } from '@/platform/session'

export interface RecentSearch {
  text: string
  filters: Record<string, string>
  label: string
  at: number
}

const KEPT = 5

export const searchKey = (entry: Pick<RecentSearch, 'text' | 'filters'>) =>
  `${entry.text}\u0000${JSON.stringify(entry.filters)}`

export const useRecentSearches = <T extends RecentSearch>(storageKey: string) => {
  const { user } = useSession()
  const recentSearches = useStorage<T[]>(() => `${storageKey}:${user.value?.id ?? 'guest'}`, [])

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
