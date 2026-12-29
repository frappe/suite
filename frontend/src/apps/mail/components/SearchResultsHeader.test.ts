import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import SearchResultsHeader from '@/apps/mail/components/SearchResultsHeader.vue'
import { translationPlugin } from '@/platform/translation'

vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({
    accountId: 'a',
    userResource: {
      data: {
        accounts: [
          { id: 'a', _name: 'ada@work.test' },
          { id: 'b', _name: 'ada@home.test' },
        ],
      },
    },
    mailboxIds: { inbox: 'm-inbox' },
    mailboxes: { data: [{ id: 'm-spam', _name: 'Spam', slug: 'junk' }] },
    unifiedFolders: { data: [{ slug: 'junk', name: 'Spam', role: 'junk' }] },
  }),
}))

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

async function mountHeader(search: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/mail/account/:accountId/mailbox/:mailbox',
        name: 'mail-mailbox',
        component: { render: () => null },
      },
    ],
  })
  await router.push(`/mail/account/a/mailbox/search?${search}`)
  const root = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(SearchResultsHeader) })
  app.provide('$user', { data: { show_reading_pane: 1 } })
  app.use(createPinia()).use(router).use(translationPlugin)
  app.mount(root)
  await nextTick()
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const clear = () =>
    [...root.querySelectorAll('button')].find(
      (b) => (b.getAttribute('label') ?? b.textContent?.trim()) === 'Clear',
    )!
  return { root, clear, query: () => router.currentRoute.value.query }
}

it('clears the filters and keeps searching every account', async () => {
  const { clear, query } = await mountHeader('text=invoice&isRead=false&all_accounts=1')

  clear().click()

  await vi.waitFor(() => expect(query()).toEqual({ text: 'invoice', all_accounts: '1' }))
})

it('names the folder searched in one account and in all of them', async () => {
  const one = await mountHeader('text=invoice&inMailbox=m-spam')
  expect(one.root.textContent).toContain('in: Spam')
  cleanup?.()

  const all = await mountHeader('text=invoice&inMailbox=junk&all_accounts=1')
  expect(all.root.textContent).toContain('in: Spam')
})
