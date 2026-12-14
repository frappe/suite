import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import AppSidebar from '@/apps/people/components/AppSidebar.vue'

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    SidebarSection: defineComponent({
      setup:
        (_props, { slots }) =>
        () =>
          h('div', slots.default?.()),
    }),
    SidebarItem: defineComponent({
      props: { label: String, route: [String, Object] },
      setup: (props) => () =>
        h('a', {
          'data-row': props.label,
          'data-to': typeof props.route === 'string' ? props.route : undefined,
        }),
    }),
  }
})
vi.mock('@/platform/area-sidebar', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    AreaSidebar: defineComponent({
      setup:
        (_props, { slots }) =>
        () =>
          h('div', slots.default?.()),
    }),
    AccountSwitcher: defineComponent({ setup: () => () => null }),
  }
})
vi.mock('@/apps/people/stores/user', () => ({
  userStore: () => ({ accountId: 'acc', userResource: { data: { accounts: [] } } }),
}))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  useRoute: () => ({ name: 'people-contacts', params: { accountId: 'acc' } }),
  useRouter: () => ({ push: () => {} }),
}))

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

describe('the Contacts sidebar', () => {
  it('leads with Back to Mail, then Contacts and Address Books', async () => {
    const root = document.createElement('div')
    const app = createApp({ setup: () => () => h(AppSidebar) })
    app.config.globalProperties.__ = (text: string) => text
    app.mount(root)
    await nextTick()
    cleanup = () => app.unmount()

    const rows = [...root.querySelectorAll<HTMLElement>('[data-row]')]
    expect(rows.map((row) => row.dataset.row)).toEqual([
      'Back to Mail',
      'Contacts',
      'Address Books',
    ])
    expect(rows[0].dataset.to).toBe('/mail')
  })
})
