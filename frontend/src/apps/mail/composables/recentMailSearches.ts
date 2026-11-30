import type { MailRecentSearch } from '@/apps/mail/components/CommandPalette/types'
import { searchKey, useRecentSearches } from '@/platform/phone-search'

// The searches the reader ran last, offered before anything is typed: by the palette, and by a
// phone's search screen.
const STORAGE_KEY = 'mail-recent-searches'

export const useRecentMailSearches = () => {
  const recent = useRecentSearches<MailRecentSearch>(STORAGE_KEY)
  /** Keeps a search as the most recent, dropping an earlier copy of the same one. */
  const rememberSearch = (
    search: Pick<MailRecentSearch, 'text' | 'filters' | 'label' | 'account'>,
  ) => recent.rememberSearch({ ...search, resultType: 'mail-recent-search' })
  return { ...recent, rememberSearch, searchKey }
}
