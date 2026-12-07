import { computed } from 'vue'

import { api, useQuery } from '@/api'
import type { UserAccount } from '@/apps/mail/types'

const ACCOUNT_STORAGE_KEY = 'mail-account-id'

export function useDefaultMailAccount(
  filter: (account: UserAccount) => boolean,
  enabled: () => boolean,
): () => string | false {
  const user = useQuery(api.mail.account.get, () => (enabled() ? {} : false))
  const accountId = computed(() => {
    const accounts = (user.data?.accounts ?? []).filter(filter)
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
    return localStorage.getItem(ACCOUNT_STORAGE_KEY)
  } catch {
    return null
  }
}
