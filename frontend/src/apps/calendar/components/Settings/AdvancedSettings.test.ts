import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive } from 'vue'

import { openSettings, settingsSection } from '@/platform/settings'
import { requireTestElement } from '@/platform/testing/dom'

import AdvancedSettings from './AdvancedSettings.vue'

const state = vi.hoisted(() => ({
  config: { server_url: '', calendar_url: '', username: '' },
  directory: true,
}))
vi.mock('@/platform/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/platform/session')>()),
  useSession: () => ({ user: { value: { is_mail_directory_configured: state.directory } } }),
}))
vi.mock('./ImportSettings.vue', () => ({ default: { render: () => null } }))
vi.mock('./ExportSettings.vue', () => ({ default: { render: () => null } }))
vi.mock('@/api', () => ({
  api: { mail: { calendar: { clientConfig: { id: 'client_config' } } } },
  useQuery: () => reactive({ data: state.config }),
}))
vi.mock('frappe-ui', () => ({
  SettingsHeader: { render: () => null },
  SettingsBody: defineComponent({
    setup(_, { slots }) {
      return () => h('main', slots.default?.())
    },
  }),
  Button: defineComponent({
    props: { label: { type: String, default: '' } },
    setup(props) {
      return () => h('button', props.label)
    },
  }),
  Dialog: defineComponent({
    props: { open: Boolean, title: { type: String, default: '' } },
    setup(props, { slots }) {
      return () => {
        if (!props.open) {
          return null
        }

        return h('dialog', { 'aria-label': props.title }, slots.default?.())
      }
    },
  }),
  SettingsRow: defineComponent({
    props: { title: { type: String, default: '' } },
    setup(props, { slots }) {
      return () => h('section', [props.title, slots.default?.()])
    },
  }),
}))

let app: ReturnType<typeof createApp>
function mount() {
  const root = document.createElement('div')
  app = createApp(AdvancedSettings)
  app.config.globalProperties.__ = (text: string) => text
  app.config.errorHandler = vi.fn()
  app.mount(root)
  return root
}

beforeEach(() => {
  window.__ = (text: string) => text
  state.config = { server_url: '', calendar_url: '', username: '' }
  state.directory = true
  settingsSection.value = undefined
})
afterEach(() => app.unmount())

it('leaves out Calendar client setup on a site with no CalDAV server', () => {
  const root = mount()
  expect(root.textContent).not.toContain('Calendar client setup')
  expect(root.textContent).toContain('Import')
  expect(root.textContent).toContain('Export')
})
it('shows the CalDAV details once Calendar client setup is opened', async () => {
  state.config = {
    server_url: 'https://dav.example.com',
    calendar_url: 'https://dav.example.com/maya/personal',
    username: 'maya@example.com',
  }
  const root = mount()
  expect(root.textContent).not.toContain('https://dav.example.com')
  const row = Array.from(root.querySelectorAll('section')).find((section) =>
    section.textContent.startsWith('Calendar client setup'),
  )
  requireTestElement(row?.querySelector('button'), HTMLButtonElement).click()
  await nextTick()
  const dialog = requireTestElement(root.querySelector('dialog'), HTMLElement)
  expect(dialog.textContent).toContain('https://dav.example.com/maya/personal')
  expect(dialog.textContent).toContain('maya@example.com')
})
it('sends people to app passwords for the password, where the site has a Mailroom', async () => {
  state.config = { server_url: 'https://dav.example.com', calendar_url: '', username: '' }
  openSettings('calendar.advanced', 'client-setup')
  const root = mount()
  const dialog = requireTestElement(root.querySelector('dialog'), HTMLElement)
  expect(dialog.textContent).toContain('Use an app password for authentication.')
  const create = Array.from(dialog.querySelectorAll('button')).find(
    (button) => button.textContent === 'Create an app password',
  )
  requireTestElement(create, HTMLButtonElement).click()
  await nextTick()
  expect(root.querySelector('dialog')).toBeNull()
  expect(settingsSection.value).toBe('mail.advanced.app-passwords')
})
it('asks for the mail account password where the site has no Mailroom', () => {
  state.config = { server_url: 'https://dav.example.com', calendar_url: '', username: '' }
  state.directory = false
  openSettings('calendar.advanced', 'client-setup')
  const dialog = requireTestElement(mount().querySelector('dialog'), HTMLElement)
  expect(dialog.textContent).toContain('Use your mail account password for authentication.')
  expect(dialog.textContent).not.toContain('app password')
})
it.each([
  ['import', 'Import'],
  ['export', 'Export'],
  ['client-setup', 'Calendar client setup'],
] as const)('opens %s when Settings is opened on it', (section, title) => {
  state.config = { server_url: 'https://dav.example.com', calendar_url: '', username: '' }
  openSettings('calendar.advanced', section)
  expect(mount().querySelector('dialog')?.getAttribute('aria-label')).toBe(title)
})
