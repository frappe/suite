import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import CalendarsSettings from './CalendarsSettings.vue'

interface MenuOption {
  label: string
  condition?: () => boolean
  onClick: () => void
}

/** What the page's fakes share with the tests. */
interface Fakes {
  calendars: Record<string, unknown>[]
}

const state = vi.hoisted((): Fakes => ({ calendars: [] }))
vi.mock('@/apps/calendar/stores/user', () => ({
  userStore: () => ({
    accountId: 'personal',
    calendars: {
      get data() {
        return state.calendars
      },
    },
  }),
}))
vi.mock('@/apps/calendar/utils', async (original) => ({
  ...(await original<typeof import('@/apps/calendar/utils')>()),
  raiseToast: vi.fn(),
}))
vi.mock('@/apps/calendar/utils/color', () => ({ eventColor: () => 'green' }))
// Stands in for the edit dialog: says which calendar it is open on, and has its Delete button
vi.mock('@/apps/calendar/components/Modals/CalendarModal.vue', () => ({
  default: defineComponent({
    props: { modelValue: Boolean, calendar: { type: Object, default: undefined } },
    emits: ['delete'],
    setup(props, { emit }) {
      return () => {
        if (!props.modelValue) {
          return null
        }

        return h('dialog', [
          `Edit ${props.calendar?._name}`,
          h('button', { onClick: () => emit('delete') }, 'Delete'),
        ])
      }
    },
  }),
}))
// Lists what the menu offers beside its button, as the real one does once opened
vi.mock('@/platform/feedback', () => ({
  Dropdown: defineComponent(
    (props: { options: MenuOption[] }, { slots }) =>
      () => {
        const offered = props.options.filter((option) => option.condition?.() ?? true)
        return h('menu', [
          slots.default?.(),
          offered.map((option) => h('li', { onClick: option.onClick }, option.label)),
        ])
      },
    { props: ['options'] },
  ),
  failureLine: (error: Error | null) => error?.message,
}))
// Stands in for the question asked before a calendar is deleted: says which calendar it asks about
vi.mock('@/apps/calendar/components/Modals/DeleteCalendarModal.vue', () => ({
  default: defineComponent({
    props: { modelValue: Boolean, calendar: { type: Object, default: undefined } },
    setup(props) {
      return () => {
        if (!props.modelValue) {
          return null
        }

        return h('dialog', `Delete ${props.calendar?._name}?`)
      }
    },
  }),
}))
vi.mock('@/api', () => ({ api: {}, client: {} }))
vi.mock('frappe-ui', () => ({
  toast: { create: vi.fn() },
  Badge: { render: () => null },
  ErrorMessage: defineComponent({
    props: { message: { type: String, default: undefined } },
    setup(props) {
      return () => props.message && h('p', { role: 'alert' }, props.message)
    },
  }),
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
  // A dialog's own buttons, such as a small form's Save, follow what is in it
  Dialog: defineComponent({
    props: {
      open: Boolean,
      title: { type: String, default: '' },
      actions: { type: Array<{ label: string; onClick: () => void }>, default: () => [] },
    },
    setup(props, { slots }) {
      return () => {
        if (!props.open) {
          return null
        }

        const actionButtons = props.actions.map((action) =>
          h('button', { onClick: action.onClick }, action.label),
        )
        return h('dialog', { 'aria-label': props.title }, [slots.default?.(), actionButtons])
      }
    },
  }),
  FormControl: defineComponent({
    props: {
      modelValue: { type: [String, Boolean], default: '' },
      label: { type: String, default: '' },
      error: { type: String, default: undefined },
    },
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () => [
        h('input', {
          'aria-label': props.label,
          value: props.modelValue,
          onInput: (event: Event) =>
            emit('update:modelValue', requireTestElement(event.target, HTMLInputElement).value),
        }),
        props.error && h('p', { role: 'alert' }, props.error),
      ]
    },
  }),
  SettingsRow: defineComponent({
    props: { title: { type: String, default: '' } },
    setup(props, { slots }) {
      return () => h('section', [props.title, slots.default?.()])
    },
  }),
}))

/** The words as they are shown, with what they name filled in. */
function shown(message: string, named?: unknown) {
  // What is named comes as a list, or as nothing
  const values = [named].flat()

  return message.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]))
}

let app: ReturnType<typeof createApp>
function mount() {
  const root = document.createElement('div')
  app = createApp(CalendarsSettings)
  app.config.globalProperties.__ = shown
  app.config.errorHandler = vi.fn()
  app.mount(root)
  return root
}

/** Presses the button called `label` in `within`. */
async function press(within: HTMLElement, label: string) {
  const button = Array.from(within.querySelectorAll('button')).find(
    (candidate) => candidate.textContent === label,
  )
  requireTestElement(button, HTMLButtonElement).click()
  await nextTick()
}

/** The row of the calendar called `name` in Your calendars. */
function calendarRow(root: HTMLElement, name: string) {
  const title = Array.from(root.querySelectorAll('span')).find((span) => span.textContent === name)
  return requireTestElement(title?.parentElement?.parentElement, HTMLElement)
}

/** The row's own button, the whole of it but its menu: a tap edits the calendar. */
function rowButton(row: HTMLElement) {
  return requireTestElement(row.querySelector('button'), HTMLButtonElement)
}

function listCalendars() {
  const own = { account: 'personal', color: null, visible: 1 }
  // Reactive, as the store's list is: a calendar shown or hidden is drawn again
  state.calendars = reactive([
    {
      ...own,
      name: 'personal|a',
      id: 'a',
      _name: 'Work',
      default: 1,
      may_write_all: 1,
      may_delete: 1,
    },
    {
      ...own,
      name: 'personal|b',
      id: 'b',
      _name: 'Holidays',
      default: 0,
      may_write_all: 1,
      may_delete: 1,
    },
    {
      ...own,
      name: 'team|c',
      account: 'team',
      id: 'c',
      _name: 'Company',
      default: 0,
      may_write_all: 0,
      may_delete: 0,
    },
  ])
}

beforeEach(() => {
  window.__ = shown
  state.calendars = []
})
afterEach(() => app.unmount())

it('opens a calendar you can edit from its row, and leaves a read-only one closed', async () => {
  listCalendars()
  const root = mount()
  expect(rowButton(calendarRow(root, 'Company')).disabled).toBe(true)
  rowButton(calendarRow(root, 'Holidays')).click()
  await nextTick()
  expect(root.querySelector('dialog')?.textContent).toContain('Edit Holidays')
})
it('hides a read-only calendar from its menu, then offers to show it again', async () => {
  listCalendars()
  const root = mount()
  const menu = () => Array.from(calendarRow(root, 'Company').querySelectorAll('li'))
  expect(menu().map((line) => line.textContent)).toEqual(['Hide'])
  menu()[0].click()
  await nextTick()
  expect(menu().map((line) => line.textContent)).toEqual(['Show'])
})
it('asks about deleting the calendar whose edit dialog Delete was pressed in', async () => {
  listCalendars()
  const root = mount()
  rowButton(calendarRow(root, 'Holidays')).click()
  await nextTick()
  await press(requireTestElement(root.querySelector('dialog'), HTMLElement), 'Delete')
  const open = Array.from(root.querySelectorAll('dialog')).map((dialog) => dialog.textContent)
  expect(open).toEqual(['Delete Holidays?'])
})
it('lists a calendar shared from another account under Shared calendars, not mine', async () => {
  listCalendars()
  const root = mount()
  await nextTick()
  const sections = Array.from(root.querySelectorAll('section')).map((section) => [
    section.querySelector('h2')?.textContent,
    Array.from(section.querySelectorAll('button span.truncate')).map((name) => name.textContent),
  ])
  expect(sections).toEqual([
    ['My calendars', ['Work', 'Holidays']],
    ['Shared calendars', ['Company']],
  ])
})
