import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, reactive, type Component } from 'vue'

import { translate } from '@/platform/translation'

import ContactsExportSettings from './ContactsExportSettings.vue'
import MailExportSettings from './MailExportSettings.vue'

vi.mock('@/apps/mail/socket', () => ({ useMailSocket: () => ({ on: vi.fn(), off: vi.fn() }) }))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({
    accountId: 'personal',
    mailboxes: { data: [] },
    userResource: { data: { name: 'leo@example.com' } },
  }),
}))
vi.mock('@/api', async () => {
  const { api } = await import('@/apps/mail/client/generated')
  const { fakeMutation } = await import('@/platform/testing/mutations')
  return {
    api: { mail: api },
    useQuery: () => reactive({ data: undefined, isFetching: false, error: null }),
    useMutation: () => fakeMutation(vi.fn(), vi.fn()),
  }
})
vi.mock('frappe-ui', () => {
  const slot = { template: '<div><slot /></div>' }
  return {
    Alert: slot,
    ErrorMessage: slot,
    FormControl: slot,
    SettingsRow: slot,
    Switch: slot,
    Button: defineComponent({
      props: { label: { type: String, default: '' }, href: { type: String, default: undefined } },
      setup: (props) => () => h(props.href ? 'a' : 'button', { href: props.href }, props.label),
    }),
  }
})

let app: ReturnType<typeof createApp>
afterEach(() => app.unmount())

it.each([
  ['mail', MailExportSettings, '/mail/imports-exports?tab=export&kind=mail'],
  ['contacts', ContactsExportSettings, '/mail/imports-exports?tab=export&kind=contacts'],
] satisfies [string, Component, string][])(
  'the %s export form links to the history of exports of its kind',
  (_kind, form, href) => {
    const root = document.createElement('div')
    app = createApp({ render: () => h(form, { isActive: true }) })
    app.config.globalProperties.__ = translate
    app.mount(root)

    const history = Array.from(root.querySelectorAll('a')).find(
      (link) => link.textContent === 'View history',
    )
    expect(history?.getAttribute('href')).toBe(href)
  },
)
