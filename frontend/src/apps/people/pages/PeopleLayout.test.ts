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

it('updates the active account when switching between contact lists and keeps query and hash on shortcuts', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/contacts', children: routes }],
  })
  const pinia = createPinia()
  const app = createApp(RouterView).use(pinia)

  await router.push('/contacts/account/personal/contacts')
  app.use(router).mount(document.createElement('div'))
  try {
    expect(userStore(pinia).accountId).toBe('personal')
    await router.push('/contacts/account/support/contacts')
    expect(userStore(pinia).accountId).toBe('support')
    await router.push('/contacts/contacts?view=card#notes')
    expect(router.currentRoute.value.fullPath).toBe(
      '/contacts/account/support/contacts?view=card#notes',
    )
  } finally {
    app.unmount()
    localStorage.removeItem('mail-account-id')
  }
})
