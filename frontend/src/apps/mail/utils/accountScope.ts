import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue'

import { api, useQuery } from '@/api'
import { deriveMailboxIds, userStore, type MailboxRole } from '@/apps/mail/stores/user'
import type { UserAccount } from '@/apps/mail/types'
import type { QueryState } from '@/platform/server-state'

import type {
  GetIdentitiesOutput,
  GetMailboxesOutput,
  GetScreenedAddressesOutput,
} from '../client/generated'

export interface AccountScope {
  accountId: ComputedRef<string>
  account: ComputedRef<UserAccount | undefined>
  mailboxes: ComputedRef<QueryState<GetMailboxesOutput>>
  mailboxIds: ComputedRef<Record<MailboxRole, string>>
  identities: ComputedRef<QueryState<GetIdentitiesOutput>>
  screenedAddresses: ComputedRef<QueryState<GetScreenedAddressesOutput>>
}

export const useAccountScope = (owner?: () => string | undefined): AccountScope => {
  const store = userStore()
  const accountId = computed(() => owner?.() || store.accountId)
  const isOwn = computed(() => accountId.value === store.accountId)
  const account = () => (accountId.value && !isOwn.value ? { account: accountId.value } : false)
  const mailboxes = useQuery(api.mail.mailboxes.list, account)
  const identities = useQuery(api.mail.identities.list, account)
  const screenedAddresses = useQuery(api.mail.screening.list, account)
  return {
    accountId,
    account: computed(() =>
      store.userResource?.data?.accounts?.find((a) => a.id === accountId.value),
    ),
    mailboxes: computed(() => (isOwn.value ? store.mailboxes : mailboxes)),
    identities: computed(() => (isOwn.value ? store.identities : identities)),
    screenedAddresses: computed(() => (isOwn.value ? store.screenedAddresses : screenedAddresses)),
    mailboxIds: computed(() => (isOwn.value ? store.mailboxIds : deriveMailboxIds(mailboxes.data))),
  }
}

const ACCOUNT_SCOPE: InjectionKey<AccountScope> = Symbol('mail-account-scope')

export const provideAccountScope = (owner: () => string | undefined): AccountScope => {
  const scope = useAccountScope(owner)
  provide(ACCOUNT_SCOPE, scope)
  return scope
}

export const injectAccountScope = (): AccountScope =>
  inject(ACCOUNT_SCOPE, () => useAccountScope(), true)

/** @returns The scope of the page this is shown in, or none where the page works in the user's own account. */
export const pageAccountScope = (): AccountScope | null => inject(ACCOUNT_SCOPE, null)
