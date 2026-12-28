import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, inject, nextTick, provide, ref, type Ref } from 'vue'

import { settingsSection } from '@/platform/settings'
import SettingsDialogRow from '@/platform/settings/SettingsDialogRow.vue'
import { requireTestElement } from '@/platform/testing/dom'
import { SETTINGS_GROUPS_KEY, type SettingsGroup } from '@/shell/settings/settings'

import SuiteSettingsDialog from './SuiteSettingsDialog.vue'

vi.mock('vue-router', () => ({ useRoute: () => ({ meta: {} }) }))
vi.mock('@/shell/useIsMobile', () => ({ isMobile: false }))
vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))
vi.mock('@/platform/session', async () => {
  const { ref: sessionRef } = await import('vue')
  return {
    useSession: () => ({ status: sessionRef('ready'), user: sessionRef({ fullName: 'Maya' }) }),
  }
})
vi.mock('@/shell/settings/SettingsDrillIn.vue', () => ({ default: { render: () => null } }))
vi.mock('frappe-ui', () => {
  function slotIn(tag: string) {
    return defineComponent({
      setup(_, { slots }) {
        return () => h(tag, slots.default?.())
      },
    })
  }

  const Dialog = defineComponent({
    props: { open: Boolean, title: { type: String, default: '' } },
    setup(props) {
      return () => {
        if (!props.open) {
          return null
        }

        return h('dialog', { 'aria-label': props.title })
      }
    },
  })
  return {
    useDismissOnBack: () => {},
    Avatar: { render: () => null },
    Button: { render: () => null },
    Dialog: Object.assign(Dialog, { Close: { render: () => null } }),
    LoadingIndicator: { render: () => null },
    SettingsRow: { render: () => null },
    SettingsDialog: defineComponent({
      props: { open: Boolean, tab: { type: String, default: '' } },
      emits: ['update:tab'],
      setup(props, { emit, slots }) {
        provide('tab', () => props.tab)
        provide('pickTab', (tab: string) => emit('update:tab', tab))
        return () => {
          if (!props.open) {
            return null
          }

          return h('div', { role: 'dialog', 'data-tab': props.tab }, slots.default?.())
        }
      },
    }),
    SettingsSidebar: slotIn('nav'),
    SettingsContent: slotIn('main'),
    SettingsPanel: defineComponent({
      props: { value: { type: String, required: true } },
      setup(props, { slots }) {
        const tab = inject<() => string>('tab')
        return () => {
          if (tab?.() !== props.value) {
            return null
          }

          return slots.default?.()
        }
      },
    }),
    SettingsNavGroup: defineComponent({
      props: { label: { type: String, default: '' } },
      setup(props, { slots }) {
        return () => h('section', [h('h2', props.label), slots.default?.()])
      },
    }),
    SettingsNavItem: defineComponent({
      props: { value: { type: String, required: true } },
      setup(props, { slots }) {
        const pickTab = inject<(tab: string) => void>('pickTab')
        return () =>
          h('button', { role: 'tab', onClick: () => pickTab?.(props.value) }, slots.default?.())
      },
    }),
    TextInput: defineComponent({
      props: { modelValue: { type: String, default: '' } },
      emits: ['update:modelValue'],
      setup(props, { emit, expose }) {
        const input = ref<HTMLInputElement>()
        expose({ focus: () => input.value?.focus() })
        return () =>
          h('input', {
            ref: input,
            value: props.modelValue,
            onInput: (event: Event) =>
              emit('update:modelValue', requireTestElement(event.target, HTMLInputElement).value),
          })
      },
    }),
  }
})

const hasServers: Ref<boolean> = ref(true)
const ExportPage = defineComponent({
  setup() {
    return () =>
      h(SettingsDialogRow, {
        title: 'Export mail',
        action: 'Export',
        section: 'account.import-export.export',
      })
  },
})
const AdvancedPage = defineComponent({
  setup() {
    return () =>
      hasServers.value &&
      h(SettingsDialogRow, {
        title: 'Mail client setup',
        action: 'Show',
        section: 'mail.advanced.client-setup',
      })
  },
})

function body() {
  return Promise.resolve({ render: () => null })
}

const account: SettingsGroup = {
  label: () => 'Account',
  tabs: [{ id: 'account.profile', label: () => 'Profile', icon: '', body }],
}
const mail: SettingsGroup = {
  label: () => 'Mail',
  tabs: [
    {
      id: 'mail.sending',
      label: () => 'Sending',
      icon: '',
      body,
      sections: [{ id: 'auto-reply', label: () => 'Auto-reply', keywords: () => 'vacation' }],
    },
    {
      id: 'account.import-export',
      label: () => 'Export',
      icon: '',
      body: () => Promise.resolve(ExportPage),
      sections: [
        { id: 'export', label: () => 'Export mail' },
        { id: 'export-contacts', label: () => 'Export contacts' },
      ],
    },
    {
      id: 'mail.advanced',
      label: () => 'Advanced',
      icon: '',
      body: () => Promise.resolve(AdvancedPage),
      sections: [{ id: 'client-setup', label: () => 'Mail client setup', keywords: () => 'IMAP' }],
    },
  ],
}

const hasCalendar: Ref<boolean> = ref(false)
const calendar: SettingsGroup = {
  label: () => 'Calendar',
  condition: () => hasCalendar.value,
  tabs: [{ id: 'calendar.general', label: () => 'General', icon: '', body }],
}

const isOpen = ref(true)
let app: ReturnType<typeof createApp>
let root: HTMLElement
async function mount() {
  root = document.createElement('div')
  app = createApp({ render: () => h(SuiteSettingsDialog, { open: isOpen.value }) })
  app.config.globalProperties.__ = (text: string) => text
  app.provide(SETTINGS_GROUPS_KEY, [account, mail, calendar])
  document.body.append(root)
  app.mount(root)
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function row(item: Element) {
  const kind = item.getAttribute('role') ?? item.tagName.toLowerCase()
  const text = item.textContent.trim()
  return `${kind} ${text}`
}

function sidebar() {
  return Array.from(root.querySelectorAll('nav button, nav p')).map(row)
}

function searchBox() {
  return requireTestElement(root.querySelector('nav input'), HTMLInputElement)
}

async function search(text: string) {
  searchBox().value = text
  searchBox().dispatchEvent(new Event('input'))
  await nextTick()
}

function shownTab() {
  return root.querySelector('[role="dialog"]')?.getAttribute('data-tab')
}

async function pick(text: string) {
  const item = Array.from(root.querySelectorAll('nav button')).find(
    (entry) => entry.textContent.trim() === text,
  )
  requireTestElement(item, HTMLElement).click()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function openDialogs() {
  return Array.from(root.querySelectorAll('main dialog')).map((dialog) =>
    dialog.getAttribute('aria-label'),
  )
}

beforeEach(() => {
  isOpen.value = true
  hasServers.value = true
  hasCalendar.value = false
  settingsSection.value = undefined
})
afterEach(() => {
  app.unmount()
  root.remove()
})

it('shows a section found by another word for it, and opens it when picked', async () => {
  await mount()
  await search('vacation')
  expect(sidebar()).toEqual(['tab Sending', 'button Auto-reply'])
  await pick('Auto-reply')
  expect(shownTab()).toBe('mail.sending')
  expect(settingsSection.value).toBe('mail.sending.auto-reply')
})
it('opens the first section found when Enter is pressed', async () => {
  await mount()
  await search('port')
  expect(sidebar()).toEqual(['tab Export', 'button Export mail', 'button Export contacts'])
  expect(openDialogs()).toEqual([])
  searchBox().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(shownTab()).toBe('account.import-export')
  expect(openDialogs()).toEqual(['Export mail'])
})
it('walks from the search box down the tabs and found sections, and back, on the arrow keys', async () => {
  await mount()
  await search('port')
  searchBox().focus()
  const walked = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp'].map((key) => {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    return row(requireTestElement(document.activeElement, HTMLElement))
  })
  expect(walked).toEqual([
    'tab Export',
    'button Export mail',
    'button Export contacts',
    'button Export contacts',
    'button Export mail',
  ])

  for (const key of ['ArrowUp', 'ArrowUp', 'ArrowUp']) {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  }

  expect(document.activeElement).toBe(searchBox())
})
it('opens the dialog of a found section on its page, from another tab', async () => {
  await mount()
  await search('imap')
  await pick('Mail client setup')
  expect(shownTab()).toBe('mail.advanced')
  expect(openDialogs()).toEqual(['Mail client setup'])
})
it('opens a section that shows late, while its tab is still the one showing', async () => {
  hasServers.value = false
  await mount()
  await search('imap')
  await pick('Mail client setup')
  expect(openDialogs()).toEqual([])
  hasServers.value = true
  await nextTick()
  expect(openDialogs()).toEqual(['Mail client setup'])
})
it('forgets a section that never showed once its tab is left', async () => {
  hasServers.value = false
  await mount()
  await search('imap')
  await pick('Mail client setup')
  await search('')
  await pick('Sending')
  hasServers.value = true
  await pick('Advanced')
  expect(shownTab()).toBe('mail.advanced')
  expect(openDialogs()).toEqual([])
})
it('opens a tab found by its own name on Enter, asking for no section', async () => {
  await mount()
  await search('mail adv')
  searchBox().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await nextTick()
  expect(shownTab()).toBe('mail.advanced')
  expect(settingsSection.value).toBeUndefined()
})
it('stays on its tab when Enter is pressed with nothing searched for', async () => {
  await mount()
  await search('mail adv')
  searchBox().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await search('')
  searchBox().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await nextTick()
  expect(shownTab()).toBe('mail.advanced')
})
it('says so when nothing is found', async () => {
  await mount()
  await search('zebra')
  expect(sidebar()).toEqual(['p No settings match your search.'])
})
it('starts the next open with nothing searched for', async () => {
  const unfilteredTabs = ['tab Profile', 'tab Sending', 'tab Export', 'tab Advanced']
  await mount()
  expect(sidebar()).toEqual(unfilteredTabs)
  await search('vacation')
  isOpen.value = false
  await nextTick()
  isOpen.value = true
  await nextTick()
  expect(searchBox().value).toBe('')
  expect(sidebar()).toEqual(unfilteredTabs)
})
it('keeps the selected tab when another group changes and falls back when its own group disappears', async () => {
  const unfilteredTabs = ['tab Profile', 'tab Sending', 'tab Export', 'tab Advanced']
  await mount()
  await pick('Sending')
  hasCalendar.value = true
  await nextTick()
  expect(sidebar()).toEqual([...unfilteredTabs, 'tab General'])
  expect(shownTab()).toBe('mail.sending')

  hasCalendar.value = false
  await nextTick()
  expect(sidebar()).toEqual(unfilteredTabs)
  expect(shownTab()).toBe('mail.sending')

  hasCalendar.value = true
  await nextTick()
  await pick('General')
  expect(shownTab()).toBe('calendar.general')

  hasCalendar.value = false
  await nextTick()
  expect(sidebar()).toEqual(unfilteredTabs)
  expect(shownTab()).toBe('account.profile')
})
