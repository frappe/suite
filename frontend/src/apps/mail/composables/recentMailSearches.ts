import { useStorage } from '@vueuse/core'

import type { MailRecentSearch } from '@/apps/mail/components/CommandPalette/types'
import { useSession } from '@/platform/session'

const STORAGE_KEY = 'mail-recent-searches'
const KEPT = 5

export const searchKey = (entry: Pick<MailRecentSearch, 'text' | 'filters'>) =>
  `${entry.text}\u0000${JSON.stringify(entry.filters)}`

export const useRecentMailSearches = () => {
  const { user } = useSession()
  const recentSearches = useStorage<MailRecentSearch[]>(
    () => `${STORAGE_KEY}:${user.value?.id ?? 'guest'}`,
    [],
  )

  const rememberSearch = (
    search: Pick<MailRecentSearch, 'text' | 'filters' | 'label' | 'account'>,
  ) => {
    if (!search.text && !Object.keys(search.filters).length) return
    const key = searchKey(search)
    recentSearches.value = [
      { ...search, resultType: 'mail-recent-search' as const, at: Date.now() },
      ...recentSearches.value.filter((entry) => searchKey(entry) !== key),
    ].slice(0, KEPT)
  }

  const forgetSearch = (search: MailRecentSearch) => {
    const key = searchKey(search)
    recentSearches.value = recentSearches.value.filter((kept) => searchKey(kept) !== key)
  }

  const clearRecentSearches = () => (recentSearches.value = [])

  return { recentSearches, rememberSearch, forgetSearch, clearRecentSearches, searchKey }
}
