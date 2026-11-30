import type { MailRecentSearch } from '@/apps/mail/components/CommandPalette/types'
import { searchKey, useRecentSearches } from '@/platform/phone-search'

const STORAGE_KEY = 'mail-recent-searches'

export const useRecentMailSearches = () => {
  const recent = useRecentSearches<MailRecentSearch>(STORAGE_KEY)
  const rememberSearch = (
    search: Pick<MailRecentSearch, 'text' | 'filters' | 'label' | 'account'>,
  ) => recent.rememberSearch({ ...search, resultType: 'mail-recent-search' })
  return { ...recent, rememberSearch, searchKey }
}
