import { computed } from 'vue'

import { userStore } from '@/apps/mail/stores/user'
import type { ScreenedAddress } from '@/apps/mail/types'
import { matchesScreenedValue } from '@/apps/mail/utils'
import type { AccountScope } from '@/apps/mail/utils/accountScope'

/**
 * Whose remote images an account holds back, as the reader and the printout both draw mail.
 * Trusted senders, you or anyone you've accepted, load images normally. For everyone else, the
 * account's "Block Remote Images" setting withholds remote images (read-tracking pixels) until you
 * opt in.
 *
 * The screening rules in effect are the admin-managed global rules overlaid with the account's
 * own, the account's rule winning when both screen the same address or domain — mirroring the
 * backend's `get_effective_screened_email_addresses`, which the automation sieve is built from.
 */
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
  return { effectiveScreenedAddresses, blocksImagesFrom }
}
