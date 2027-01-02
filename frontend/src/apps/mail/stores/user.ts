import { defineStore } from 'pinia'
import { computed, reactive, ref, watch } from 'vue'

import { api, useQuery } from '@/api'
import type { UserAccount } from '@/apps/mail/types'
import { useSession } from '@/platform/session'

export type MailboxRole =
  | 'inbox'
  | 'sent'
  | 'drafts'
  | 'trash'
  | 'junk'
  | 'archive'
  | 'important'
  | 'snoozed'

export const SECONDARY_MAILBOX_ROLES: readonly string[] = [
  'snoozed',
  'archive',
  'junk',
  'trash',
] satisfies readonly MailboxRole[]

export const PRIMARY_MAILBOX_ROLES: readonly string[] = [
  'inbox',
  'drafts',
  'sent',
] satisfies readonly MailboxRole[]

export const isHiddenFolder = (folder: {
  role?: string | null
  total_threads?: number | null
}): boolean => folder.role === 'snoozed' && !folder.total_threads

export const takesPins = (folder?: { role?: string | null } | null): boolean =>
  !!folder && (!folder.role || folder.role === 'inbox' || folder.role === 'sent')

const primaryRank = (role?: string | null) => {
  const rank = PRIMARY_MAILBOX_ROLES.indexOf(role ?? '')
  return rank === -1 ? PRIMARY_MAILBOX_ROLES.length : rank
}

export const withStarred = <T, S>(
  folders: T[],
  roleOf: (folder: T) => string | null | undefined,
  starred: S,
): (T | S)[] => {
  const sorted = [...folders].sort((a, b) => primaryRank(roleOf(a)) - primaryRank(roleOf(b)))
  const afterInbox = folders.length ? sorted.findIndex((f) => roleOf(f) === 'inbox') + 1 : 0
  const withStar: (T | S)[] = sorted
  withStar.splice(afterInbox, 0, starred)
  return withStar
}

export const deriveMailboxIds = (
  mailboxes?: { role?: MailboxRole | null; _name?: string; id: string }[],
): Record<MailboxRole, string> => {
  const ids: Record<MailboxRole, string> = {
    inbox: '',
    sent: '',
    drafts: '',
    trash: '',
    junk: '',
    archive: '',
    important: '',
    snoozed: '',
  }
  mailboxes?.forEach((m) => {
    if (m.role) ids[m.role] = m.id
  })
  return ids
}

const ACCOUNT_STORAGE_KEY = 'mail-account-id'

export const userStore = defineStore('mail-user', () => {
  const accountId = ref('')

  const resolveAccount = (accounts?: readonly UserAccount[], routeAccountId?: string) => {
    if (!accounts?.length) return

    if (routeAccountId && accounts.some((a) => a.id === routeAccountId)) {
      if (routeAccountId !== accountId.value) setAccount(routeAccountId)
      return
    }

    const localId = localStorage.getItem(ACCOUNT_STORAGE_KEY)
    if (localId && accounts.some((a) => a.id === localId)) {
      if (localId !== accountId.value) setAccount(localId)
      return
    }

    if (accountId.value) return
    const personalId = accounts.find((a) => a.is_personal)?.id
    if (personalId) setAccount(personalId)
  }

  const setAccount = (id: string) => {
    accountId.value = id
    localStorage.setItem(ACCOUNT_STORAGE_KEY, id)
  }

  const account = () => (accountId.value ? { account: accountId.value } : false)
  const userQuery = useQuery(api.mail.account.get, () => (useSession().user.value ? {} : false))
  const userResource = reactive({
    get status() {
      return userQuery.status
    },
    get isFetching() {
      return userQuery.isFetching
    },
    get error() {
      return userQuery.error
    },
    refetch: userQuery.refetch,
    cancel: userQuery.cancel,
    get data() {
      const data = userQuery.data
      return data ? { ...data, accounts: data.accounts.filter((account) => account.in_mail) } : data
    },
  })
  const loadUser = () => userQuery.refetch()
  watch(
    () => userResource.data?.accounts,
    (accounts) => resolveAccount(accounts),
    { flush: 'sync' },
  )
  watch(
    () => userQuery.error,
    (error) => {
      if (error && 'type' in error && error.type === 'AuthenticationError')
        window.location.assign('/login?redirect-to=/mail')
    },
  )

  const unifiedFolders = useQuery(api.mail.unified.folders, () =>
    (userResource.data?.accounts.length ?? 0) > 1 ? {} : false,
  )
  const mailboxes = useQuery(api.mail.mailboxes.list, account)
  const addressBooks = useQuery(api.mail.addressBooks.list, account)
  const identities = useQuery(api.mail.identities.list, account)
  const screenedAddresses = useQuery(api.mail.screening.list, account)
  const globalScreenedAddresses = useQuery(api.mail.screening.global, () =>
    useSession().user.value ? {} : false,
  )
  const sieveScripts = useQuery(api.mail.sieve.list, account)
  const mailboxIds = computed(() => deriveMailboxIds(mailboxes.data))

  const inboxTabs = computed(() => {
    const data = userResource.data
    return data?.email_classification && data.split_inbox ? data.inbox_tabs : []
  })
  const tabCounts = useQuery(api.mail.tabs.counts, () =>
    accountId.value && mailboxIds.value.inbox && inboxTabs.value.length
      ? { account: accountId.value, mailbox: mailboxIds.value.inbox }
      : false,
  )
  const unifiedTabCounts = useQuery(api.mail.unified.tabCounts, () =>
    (userResource.data?.accounts.length ?? 0) > 1 && inboxTabs.value.length
      ? { folder: 'inbox' }
      : false,
  )
  const refreshCounts = (): Promise<unknown> => {
    if ((userResource.data?.accounts.length ?? 0) > 1) void unifiedFolders.refetch().catch(() => {})
    if (tabCounts.data) void tabCounts.refetch().catch(() => {})
    if (unifiedTabCounts.data) void unifiedTabCounts.refetch().catch(() => {})
    return mailboxes.refetch().catch(() => {})
  }

  const accountShortNames = computed<Record<string, string>>(() => {
    const accounts = userResource.data?.accounts ?? []
    const shortOf = (name: string) => name.split('@')[0] || name
    const counts: Record<string, number> = {}
    for (const account of accounts) {
      const short = shortOf(account._name ?? '')
      counts[short] = (counts[short] ?? 0) + 1
    }
    return Object.fromEntries(
      accounts.map((account) => {
        const name = account._name ?? ''
        return [name, counts[shortOf(name)] > 1 ? name : shortOf(name)]
      }),
    )
  })
  const accountAddress = (name?: string | null) =>
    (userResource.data?.accounts.length ?? 0) > 1 ? name || undefined : undefined
  const accountLabel = (name?: string | null) => {
    const address = accountAddress(name)
    return address && (accountShortNames.value[address] ?? address)
  }

  const reset = () => {
    accountId.value = ''
  }

  return {
    refreshCounts,
    accountId,
    resolveAccount,
    userResource,
    loadUser,
    mailboxes,
    mailboxIds,
    accountAddress,
    accountLabel,
    addressBooks,
    identities,
    sieveScripts,
    screenedAddresses,
    globalScreenedAddresses,
    unifiedFolders,
    inboxTabs,
    tabCounts,
    unifiedTabCounts,
    reset,
  }
})
