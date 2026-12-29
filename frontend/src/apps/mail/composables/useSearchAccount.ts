import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { userStore } from '@/apps/mail/stores/user'
import { injectAccountScope } from '@/apps/mail/utils/accountScope'
import { mailSearchRoute } from '@/apps/mail/utils/composables'
import { movedSearchFolder, searchFolders } from '@/apps/mail/utils/searchFolders'
import { accountSubmenu } from '@/platform/area-sidebar'
import { translate as __ } from '@/platform/translation'

/** @returns The account an open Mail search covers, and the menu that moves it to another account or to all of them, without leaving the user's own. A folder stays while the searched account and every account share it, and is dropped on the way to another account. */
export function useSearchAccount() {
  const route = useRoute()
  const router = useRouter()
  const store = userStore()
  const { accountId: searchedAccount, mailboxes } = injectAccountScope()

  const accounts = computed(() => store.userResource.data?.accounts ?? [])
  const hasMultipleAccounts = computed(() => accounts.value.length > 1)
  const searchesAll = computed(() => route.query.all_accounts != null)
  const accountName = computed(
    () =>
      accounts.value.find((account) => account.id === searchedAccount.value)?._name ??
      searchedAccount.value,
  )
  const label = computed(() => (searchesAll.value ? __('All accounts') : accountName.value))

  const search = (accountId: string, all: boolean) => {
    if (all === searchesAll.value && accountId === searchedAccount.value) return
    const query: Record<string, string> = {}
    for (const [key, value] of Object.entries(route.query)) {
      const scalar = Array.isArray(value) ? value[0] : value
      if (typeof scalar === 'string' && key !== 'all_accounts' && key !== 'inMailbox')
        query[key] = scalar
    }
    if (all) query.all_accounts = '1'
    const held = route.query.inMailbox
    if (typeof held === 'string' && accountId === searchedAccount.value) {
      const folder = movedSearchFolder(held, all, mailboxes.value.data)
      if (folder) query.inMailbox = folder
    }
    return router.replace(mailSearchRoute(accountId, query))
  }

  const options = computed(() =>
    accountSubmenu(accounts.value, searchedAccount.value, (accountId) => search(accountId, false), {
      label: __('All accounts'),
      active: searchesAll.value,
      onSelect: () => search(searchedAccount.value, true),
    }),
  )

  const folders = computed(() => searchFolders(searchesAll.value, mailboxes.value.data))

  return { hasMultipleAccounts, searchesAll, searchedAccount, folders, label, options }
}
