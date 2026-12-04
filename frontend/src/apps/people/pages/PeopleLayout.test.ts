import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { routes } from '../routes'
import { userStore } from '../stores/user'

vi.mock('@/api', () => ({
  api: { mail: { account: { get: 'account' }, addressBooks: { list: 'books' } } },
  useQuery: (endpoint: string) => ({
    data:
      endpoint === 'account'
        ? {
            accounts: [
              { id: 'personal', in_mail: true },
              { id: 'support', in_mail: true },
            ],
          }
        : [],
    refetch: vi.fn(),
  }),
}))
vi.mock('@/apps/people/components/AppSidebar.vue', () => ({ default: { render: () => null } }))
vi.mock('@/apps/people/pages/ContactsView.vue', () => ({ default: { render: () => null } }))

it('updates the active account when switching between contact lists', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/people', children: routes }],
  })
  const pinia = createPinia()
  const app = createApp(RouterView).use(pinia)

  await router.push('/people/account/personal/contacts')
  app.use(router).mount(document.createElement('div'))
  try {
    expect(userStore(pinia).accountId).toBe('personal')
    await router.push('/people/account/support/contacts')
    expect(userStore(pinia).accountId).toBe('support')
  } finally {
    app.unmount()
    localStorage.removeItem('mail-account-id')
  }
})
