import { computed } from 'vue'

import { api, useQuery, type OutputOf } from '@/api'
import { useDefaultMailAccount } from '@/apps/mail'
import type { PaletteSearch, PaletteSearchResult, PaletteSearchSource } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

const RESULT_LIMIT = 5

type FoundContact = OutputOf<typeof api.mail.contacts.list>['rows'][number]

function contactResult(account: string, contact: FoundContact): PaletteSearchResult {
  const email = contact.emails.find((entry) => entry.address)?.address ?? undefined
  return {
    id: contact.id,
    title: contact.full_name || email || __('Unnamed contact'),
    icon: 'lucide-user text-ink-gray-7',
    location: email,
    to: `/contacts/account/${encodeURIComponent(account)}/contacts/${encodeURIComponent(contact.id)}`,
  }
}

function useContactSearch(term: () => string | false): PaletteSearch {
  const account = useDefaultMailAccount(
    (candidate) => candidate.in_mail,
    () => Boolean(term()),
  )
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
  label: () => __('Contacts'),
  use: useContactSearch,
}
