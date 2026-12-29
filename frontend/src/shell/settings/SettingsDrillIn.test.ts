import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import { useDismissOnBack } from '../../../../node_modules/frappe-ui/src/composables/useDismissOnBack'
import SettingsDrillIn from './SettingsDrillIn.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../node_modules/frappe-ui/src/composables/useDismissOnBack')),
  Button: { render: () => null },
}))
vi.mock('@/shell/settings/SettingsList.vue', () => ({ default: { render: () => null } }))
vi.mock('@/shell/settings/SettingsTabBody.vue', () => ({ default: { render: () => null } }))

const groups = [
  {
    label: 'Account',
    tabs: [
      {
        id: 'account.profile',
        label: () => 'Profile',
        icon: '',
        body: () => Promise.resolve({ render: () => null }),
      },
    ],
  },
]

const accountSheet = ref(false)
const settings = ref(false)
const tab = ref<string>()
let app: ReturnType<typeof createApp>

beforeEach(() => {
  accountSheet.value = false
  settings.value = false
  tab.value = undefined
  const Page = defineComponent({
    setup() {
      useDismissOnBack(accountSheet, () => (accountSheet.value = false))
      return () =>
        h(SettingsDrillIn, {
          groups,
          tab: tab.value,
          open: settings.value,
          'onUpdate:open': (open: boolean) => (settings.value = open),
        })
    },
  })
  app = createApp(Page)
  app.mount(document.body.appendChild(document.createElement('div')))
})
afterEach(() => app.unmount())

const settled = () => new Promise((resolve) => setTimeout(resolve, 100))
const shownTab = () => document.querySelector('[role="region"]')?.getAttribute('aria-label')

it('stays open when opened from a sheet that closes with the same tap, until Back', async () => {
  accountSheet.value = true
  await settled()

  accountSheet.value = false
  settings.value = true
  await settled()
  expect(settings.value).toBe(true)

  history.back()
  await vi.waitFor(() => expect(settings.value).toBe(false))
})

it('goes back to where it was opened from, not to the list, when opened at a tab', async () => {
  tab.value = 'account.profile'
  settings.value = true
  await nextTick()
  await vi.waitFor(() => expect(shownTab()).toBe('Profile'))

  history.back()
  await vi.waitFor(() => expect(settings.value).toBe(false))
})
