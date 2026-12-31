import { computed } from 'vue'

import { userStore } from '@/apps/mail/stores/user'
import type { ScreenedAddress } from '@/apps/mail/types'
import { matchesScreenedValue } from '@/apps/mail/utils'
import type { AccountScope } from '@/apps/mail/utils/accountScope'

export const useRemoteImageRule = (scope: AccountScope) => {
  const { globalScreenedAddresses } = userStore()
  const effectiveScreenedAddresses = computed(() => {
    const merged = new Map<string, ScreenedAddress>()
    for (const a of globalScreenedAddresses.data ?? []) merged.set(a.email.toLowerCase(), a)
    for (const a of scope.screenedAddresses.value.data ?? []) merged.set(a.email.toLowerCase(), a)
    return [...merged.values()]
  })
  const isScreenedIn = (email: string) =>
    !!scope.identities.value.data?.some((identity) => identity.email === email) ||
    effectiveScreenedAddresses.value.some(
      (a) => a.action === 'Accepted' && matchesScreenedValue(email, a.email),
    )
  const blocksImagesFrom = (email: string) =>
    (scope.account.value?.block_remote_images ?? true) && !isScreenedIn(email)
  return { effectiveScreenedAddresses, isScreenedIn, blocksImagesFrom }
}
