import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { userStore } from '@/apps/mail/stores/user'
import { currentMailboxParam } from '@/apps/mail/utils/unifiedFolders'

export const useFollowOpenFolder = () => {
  const route = useRoute()
  const router = useRouter()
  const store = userStore()
  watch(
    () => [route.name, route.params.mailbox, store.accountId, store.mailboxes.data] as const,
    ([name, param, accountId, mailboxes]) => {
      if ((name !== 'mail-mailbox' && name !== 'mail-mail') || !mailboxes) return
      if (route.params.accountId !== accountId) return
      const next = currentMailboxParam(accountId, param, mailboxes)
      if (next === param) return
      if (next === null)
        return router.replace({ name: 'mail-account-shortcut', params: { accountId } })
      router.replace({
        name,
        params: { ...route.params, mailbox: next },
        query: route.query,
        hash: route.hash,
      })
    },
  )
}
