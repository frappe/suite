import { h, render, type AppContext } from 'vue'

import { api, client } from '@/api'
import ComposeHost from '@/apps/mail/components/ComposeHost.vue'
import MailScope from '@/apps/mail/components/MailScope.vue'
import { userStore } from '@/apps/mail/stores/user'
import type { MailRecipient } from '@/apps/mail/types'
import { useComposeMail } from '@/apps/mail/utils/composables'

export interface MountedComposeHost {
  compose(to: readonly MailRecipient[]): Promise<void>
  unmount(): void
}

async function ownAddresses(): Promise<Set<string>> {
  const accounts = userStore().userResource.data?.accounts ?? []
  const identities = await Promise.all(
    accounts.map((account) =>
      client
        .query(api.mail.identities.list, { account: account.id }, { cache: 'prefer' })
        .catch(() => []),
    ),
  )
  return new Set(
    [
      ...accounts.map((account) => account._name),
      ...identities.flat().map((id) => id.email),
    ].flatMap((email) => (email ? [email.toLowerCase()] : [])),
  )
}

export function mountComposeHost(context: AppContext): MountedComposeHost {
  const container = document.createElement('div')
  const vnode = h(
    MailScope,
    { overlay: true },
    { default: () => h(ComposeHost, { away: true }), loading: () => null },
  )
  vnode.appContext = context
  render(vnode, container)
  let unmounted = false
  const store = userStore()
  const { requestCompose } = useComposeMail()
  return {
    async compose(to) {
      if (!store.userResource.data) await store.loadUser()
      const own = await ownAddresses()
      if (unmounted) return
      requestCompose({ to: to.filter(({ email }) => !own.has(email.toLowerCase())) })
    },
    unmount() {
      unmounted = true
      render(null, container)
    },
  }
}
