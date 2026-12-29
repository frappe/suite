import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, type App } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import { useAccountSwitch } from '@/apps/mail/utils/composables'
import { rememberUnified } from '@/apps/mail/utils/unifiedFolders'

vi.mock('@/apps/mail/router', () => ({ default: {} }))
vi.mock('@/apps/mail/stores/user', () => ({
  SECONDARY_MAILBOX_ROLES: [],
  userStore: () => ({ accountId: 'alice', mailboxes: { data: [] } }),
}))

const page = { render: () => null }
const routes = [
  { path: '/account/:accountId', name: 'mail-account-shortcut', component: page },
  { path: '/account/:accountId/mailbox/:mailbox', name: 'mail-mailbox', component: page },
  { path: '/account/:accountId/mailbox/:mailbox/:threadID', name: 'mail-mail', component: page },
  { path: '/account/:accountId/outbox', name: 'mail-outbox', component: page },
  { path: '/account/:accountId/profile', name: 'mail-profile', component: page },
]

let app: App | undefined
afterEach(() => app?.unmount())

const switcherAt = async (path: string) => {
  const router: Router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(path)
  let switcher!: ReturnType<typeof useAccountSwitch>
  app = createApp(
    defineComponent({
      setup: () => {
        switcher = useAccountSwitch()
        return () => null
      },
    }),
  )
  app.use(router)
  app.mount(document.createElement('div'))
  return {
    switchAccount: async (id: string) => {
      await switcher.switchAccount(id)
      return router.currentRoute.value.fullPath
    },
    switchToAll: async () => {
      await switcher.switchToAll()
      return router.currentRoute.value.fullPath
    },
  }
}

describe('switching accounts', () => {
  it('leaves an open thread for the same folder in the other account', async () => {
    const { switchAccount } = await switcherAt('/account/alice/mailbox/receipts/t7')
    expect(await switchAccount('bob')).toBe('/account/bob/mailbox/receipts')
  })

  it('stays in the same folder from a folder', async () => {
    const { switchAccount } = await switcherAt('/account/alice/mailbox/receipts')
    expect(await switchAccount('bob')).toBe('/account/bob/mailbox/receipts')
  })

  it("stays on another account's page of the same kind", async () => {
    const { switchAccount } = await switcherAt('/account/alice/outbox')
    expect(await switchAccount('bob')).toBe('/account/bob/outbox')
  })

  it('keeps the thread open when picking the account already shown', async () => {
    const { switchAccount } = await switcherAt('/account/alice/mailbox/receipts/t7')
    expect(await switchAccount('alice')).toBe('/account/alice/mailbox/receipts/t7')
  })
})

describe('switching accounts from a search', () => {
  const search = '/account/bob/mailbox/search/t7?text=invoice'
  afterEach(() => rememberUnified(false))

  it("stays put when picking the user's own account, though the search looks in another", async () => {
    const { switchAccount } = await switcherAt(search)
    expect(await switchAccount('alice')).toBe(search)
  })

  it("leaves for the other account's Inbox", async () => {
    const { switchAccount } = await switcherAt(search)
    expect(await switchAccount('bob')).toBe('/account/bob')
  })

  it('leaves All accounts for the account picked, or stays when picking All accounts', async () => {
    rememberUnified(true)
    const { switchAccount, switchToAll } = await switcherAt(search)
    expect(await switchToAll()).toBe(search)
    expect(await switchAccount('alice')).toBe('/account/alice')
  })
})

describe('switching to every account at once', () => {
  afterEach(() => localStorage.clear())

  it('stays on Profile, as picking an account does', async () => {
    const { switchAccount, switchToAll } = await switcherAt('/account/alice/profile')
    expect(await switchToAll()).toBe('/account/alice/profile')
    expect(localStorage.getItem('mail-unified')).toBe('1')
    expect(await switchAccount('bob')).toBe('/account/bob/profile')
    expect(localStorage.getItem('mail-unified')).toBeNull()
  })
})
