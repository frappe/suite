import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import NotificationSettings from './NotificationSettings.vue'

const state = vi.hoisted(() => ({
  user: {
    email_classification: true,
    notify_categories: ['updates'],
    notify_unknown_senders: 0,
    accounts: [{ enable_screening: true }],
  },
  inboxTabs: ['primary', 'updates', 'forums', 'promotions', 'social'],
  save: vi.fn(),
}))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({ userResource: { data: state.user }, inboxTabs: state.inboxTabs }),
}))
vi.mock('@/apps/mail/utils/composables', () => ({
  useScreenSize: () => ({ isMobile: { value: false } }),
}))
vi.mock('@/platform/pwa', () => ({
  useDevicePushSwitch: () => ({
    available: { value: true },
    enabled: { value: true },
    switching: { value: false },
    toggle: () => {},
  }),
}))
vi.mock('@/platform/settings/SettingsPage.vue', () => ({
  default: defineComponent({
    setup(_, { slots }) {
      return () => h('div', slots.default?.())
    },
  }),
}))
vi.mock('@/api', () => ({
  api: { mail: { settings: { updatePreferences: 'update_preferences' } } },
  client: { mutation: (reference: string, input: unknown) => state.save(reference, input) },
}))
vi.mock('frappe-ui', () => ({
  SettingsRow: defineComponent({
    props: { title: { type: String, default: '' } },
    setup(props, { slots }) {
      return () => h('section', [props.title, slots.default?.()])
    },
  }),
  Switch: defineComponent({
    props: { modelValue: Boolean, disabled: Boolean, ariaLabel: { type: String, default: '' } },
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          type: 'checkbox',
          checked: props.modelValue,
          disabled: props.disabled,
          'aria-label': props.ariaLabel,
          onChange: (event: Event) =>
            emit('update:modelValue', requireTestElement(event.target, HTMLInputElement).checked),
        })
    },
  }),
}))

let app: ReturnType<typeof createApp>
function mount() {
  const root = document.createElement('div')
  app = createApp(NotificationSettings)
  app.config.globalProperties.__ = (text: string) => text
  app.mount(root)
  return root
}

function box(root: HTMLElement, category: string) {
  return requireTestElement(root.querySelector(`input[aria-label="${category}"]`), HTMLInputElement)
}

beforeEach(() => {
  window.__ = (text: string) => text
  state.user.notify_categories = ['updates']
  state.inboxTabs = ['primary', 'updates', 'forums', 'promotions']
  state.save.mockReset().mockResolvedValue(undefined)
})
afterEach(() => app.unmount())

it('adds a switched-on category to the ones already chosen', () => {
  const promotions = box(mount(), 'Promotions')
  promotions.checked = true
  promotions.dispatchEvent(new Event('change'))

  expect(state.save).toHaveBeenCalledWith('update_preferences', {
    notify_categories: ['updates', 'promotions'],
  })
})
it('holds a category without its own tab on, as part of Primary', () => {
  const social = box(mount(), 'Social')
  expect(social.checked).toBe(true)
  expect(social.disabled).toBe(true)
})
it('builds a second switch on the first while the first is still saving', async () => {
  let release = () => {}
  state.save.mockReturnValueOnce(new Promise<void>((resolve) => (release = resolve)))
  const root = mount()
  const forums = box(root, 'Forums')
  forums.checked = true
  forums.dispatchEvent(new Event('change'))
  const promotions = box(root, 'Promotions')
  promotions.checked = true
  promotions.dispatchEvent(new Event('change'))
  release()

  expect(state.save).toHaveBeenLastCalledWith('update_preferences', {
    notify_categories: ['updates', 'forums', 'promotions'],
  })
})
