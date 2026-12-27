import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, reactive } from 'vue'

import { translate } from '@/platform/translation'

import ExportSettings from './ExportSettings.vue'

vi.mock('@/apps/calendar/socket', () => ({
  useCalendarSocket: () => ({ on: vi.fn(), off: vi.fn() }),
}))
vi.mock('@/apps/calendar/stores/user', () => ({
  userStore: () => ({
    accountId: 'personal',
    accountCalendarOptions: () => [],
    userResource: { data: { name: 'leo@example.com' } },
  }),
}))
vi.mock('@/api', async (original) => {
  const { fakeMutation } = await import('@/platform/testing/mutations')
  return {
    ...(await original<typeof import('@/api')>()),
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

it('links to the history of calendar exports', () => {
  const root = document.createElement('div')
  app = createApp(ExportSettings)
  app.config.globalProperties.__ = translate
  app.mount(root)

  const history = Array.from(root.querySelectorAll('a')).find(
    (link) => link.textContent === 'View history',
  )
  expect(history?.getAttribute('href')).toBe('/mail/imports-exports?tab=export&kind=calendar')
})
