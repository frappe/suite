import { computed } from 'vue'

import { api, useQuery, type OutputOf } from '@/api'
import type { PaletteSearch, PaletteSearchResult, PaletteSearchSource } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

const RESULT_LIMIT = 5

type FoundContact = OutputOf<typeof api.mail.contacts.list>['rows'][number]

function useDefaultAccount(enabled: () => boolean): () => string | false {
  const user = useQuery(api.mail.account.get, () => (enabled() ? {} : false))
  const accountId = computed(() => {
    const accounts = (user.data?.accounts ?? []).filter((account) => account.in_mail)
    const stored = storedAccountId()
    const account =
      accounts.find((candidate) => candidate.id === stored) ??
      accounts.find((candidate) => candidate.is_personal) ??
      accounts[0]
    return account?.id ?? false
  })
  return () => accountId.value
}

function storedAccountId(): string | null {
  try {
    return localStorage.getItem('mail-account-id')
  } catch {
    return null
  }
}

function contactResult(account: string, contact: FoundContact): PaletteSearchResult {
  const email = contact.emails.find((entry) => entry.address)?.address ?? undefined
  return {
    id: contact.id,
    title: contact.full_name || email || __('Unnamed contact'),
    icon: 'lucide-user text-ink-gray-7',
    location: email,
    to: `/people/account/${encodeURIComponent(account)}/contacts/${encodeURIComponent(contact.id)}`,
  }
}

function useContactSearch(term: () => string | false): PaletteSearch {
  const account = useDefaultAccount(() => Boolean(term()))
  const found = useQuery(api.mail.contacts.list, () => {
    const text = term()
    const id = account()
    return text && id ? { account: id, filter: { text }, start: 0, limit: RESULT_LIMIT } : false
  })
  const results = computed(() => {
    const id = account()
    return id ? (found.data?.rows ?? []).map((contact) => contactResult(id, contact)) : []
  })
  return {
    get results() {
      return results.value
    },
    get isFetching() {
      return found.isFetching
    },
    cancel: () => found.cancel(),
  }
}

export const peoplePaletteSearch: PaletteSearchSource = {
  area: 'people',
  label: () => __('People'),
  use: useContactSearch,
}
