import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import AccountExportSettings from './AccountExportSettings.vue'

interface Listing {
  is_available: boolean
  rows: Record<string, unknown>[]
}

interface Server {
  listing?: Listing
}

const state = vi.hoisted(() => {
  const server: Server = {}
  return { start: vi.fn(), cancel: vi.fn(), confirm: vi.fn(), refetch: vi.fn(), ...server }
})
vi.mock('@/apps/mail/socket', () => ({ useMailSocket: () => ({ on: vi.fn(), off: vi.fn() }) }))
vi.mock('@/platform/feedback', () => ({
  confirm: state.confirm,
  failureText: (error: Error) => error.message,
}))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({
    accountId: 'personal',
    userResource: { data: { accounts: [{ id: 'personal', _name: 'leo@example.com' }] } },
  }),
}))
vi.mock('@/api', async () => {
  const { reactive } = await import('vue')
  const { api } = await import('@/apps/mail/client/generated')
  const { fakeMutation } = await import('@/platform/testing/mutations')
  const runs = new Map<unknown, (input: unknown) => unknown>([
    [api.accountExports.start, state.start],
    [api.accountExports.cancel, state.cancel],
  ])
  return {
    api: { mail: api },
    useQuery: () => reactive({ data: state.listing, error: null, refetch: state.refetch }),
    useMutation: (reference: unknown) => fakeMutation(runs.get(reference)!, vi.fn()),
  }
})
vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Progress')),
  ErrorMessage: defineComponent({
    props: { message: { type: String, default: undefined } },
    setup: (props) => () => props.message && h('p', { role: 'alert' }, props.message),
  }),
  FormLabel: defineComponent({
    props: { label: { type: String, default: '' } },
    setup: (props) => () => h('label', props.label),
  }),
  LoadingIndicator: { render: () => h('i') },
  Badge: defineComponent({
    props: { label: { type: String, default: '' } },
    setup: (props) => () => h('b', props.label),
  }),
  Alert: defineComponent({
    props: { title: { type: String, default: '' } },
    setup: (props) => () => h('p', { role: 'status' }, props.title),
  }),
  Checkbox: defineComponent({
    props: { label: { type: String, default: '' }, modelValue: Boolean },
    emits: ['update:modelValue'],
    setup:
      (props, { emit }) =>
      () =>
        h('input', {
          type: 'checkbox',
          'aria-label': props.label,
          checked: props.modelValue,
          onChange: (event: Event) => {
            if (event.target instanceof HTMLInputElement)
              emit('update:modelValue', event.target.checked)
          },
        }),
  }),
  FormControl: defineComponent({
    props: { label: { type: String, default: '' }, modelValue: { type: null, default: '' } },
    emits: ['update:modelValue'],
    setup:
      (props, { emit }) =>
      () =>
        h('input', {
          'aria-label': props.label,
          value: props.modelValue,
          onInput: (event: Event) => {
            if (event.target instanceof HTMLInputElement)
              emit('update:modelValue', event.target.value)
          },
        }),
  }),
  Button: defineComponent({
    props: {
      label: { type: String, default: '' },
      href: { type: String, default: undefined },
      disabled: Boolean,
      loading: Boolean,
    },
    setup: (props) => () =>
      props.href
        ? h('a', { href: props.href }, props.label)
        : h('button', { disabled: props.disabled || props.loading }, props.label),
  }),
}))

const exported = (fields: Record<string, unknown>) => ({
  name: 'aex1',
  account: 'personal',
  status: 'Completed',
  stage: '',
  failure: '',
  contents: ['Mail', 'Calendars', 'Contacts', 'Filters'],
  mail_format: 'Maildir',
  progress: 100,
  messages_found: 0,
  messages_read: 0,
  messages: 0,
  events: 0,
  contacts: 0,
  filters: 0,
  items_failed: 0,
  size: 0,
  is_downloadable: false,
  retries_left: 0,
  creation: '2026-03-04 10:00:00',
  completed_at: null,
  expires_at: null,
  ...fields,
})

let app: ReturnType<typeof createApp>
function mount() {
  const root = document.createElement('div')
  app = createApp(AccountExportSettings)
  app.mount(root)
  return root
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const status = (root: HTMLElement) => root.querySelector('[role="status"]')?.textContent

function field(root: HTMLElement, label: string) {
  return requireTestElement(root.querySelector(`[aria-label="${label}"]`), HTMLInputElement)
}

async function toggle(root: HTMLElement, label: string) {
  const box = field(root, label)
  box.checked = !box.checked
  box.dispatchEvent(new Event('change'))
  await settle()
}

function button(root: HTMLElement, label: string) {
  const found = Array.from(root.querySelectorAll('button')).find(
    (entry) => entry.textContent === label,
  )
  return requireTestElement(found, HTMLButtonElement)
}

async function startExport(root: HTMLElement) {
  button(root, 'Start export').click()
  await settle()
  return state.start.mock.lastCall?.[0]
}

beforeEach(() => {
  window.__ = (text: string) => text
  state.listing = { is_available: true, rows: [] }
  for (const run of [state.start, state.cancel, state.confirm, state.refetch]) run.mockReset()
  state.refetch.mockResolvedValue(undefined)
})
afterEach(() => app.unmount())

it('starts an export of what the person chose, in the mail format only while mail is in it', async () => {
  const root = mount()

  expect(await startExport(root)).toEqual({
    account: 'personal',
    contents: ['Mail', 'Calendars', 'Contacts', 'Filters'],
    mail_format: 'Maildir',
  })

  const format = field(root, 'Mail format')
  format.value = 'mbox'
  format.dispatchEvent(new Event('input'))
  await toggle(root, 'Calendars')
  expect(await startExport(root)).toEqual({
    account: 'personal',
    contents: ['Mail', 'Contacts', 'Filters'],
    mail_format: 'mbox',
  })

  await toggle(root, 'Mail')
  expect(root.querySelector('[aria-label="Mail format"]')).toBeNull()
  expect(await startExport(root)).toEqual({
    account: 'personal',
    contents: ['Contacts', 'Filters'],
  })

  await toggle(root, 'Contacts')
  await toggle(root, 'Filters')
  expect(button(root, 'Start export').disabled).toBe(true)
})

it('offers a completed export to download from its own address, with its size and until when', () => {
  state.listing = {
    is_available: true,
    rows: [
      exported({
        name: 'aex2',
        messages: 1204,
        events: 12,
        contacts: 1,
        filters: 2,
        size: 2048,
        is_downloadable: true,
        expires_at: '2026-03-11 10:05:00',
      }),
    ],
  }
  const root = mount()

  const links = Array.from(root.querySelectorAll('a[download]'))
  expect(links.map((link) => [link.textContent?.trim(), link.getAttribute('href')])).toEqual([
    ['Download', '/api/suite/mail/account-exports/aex2/download'],
  ])
  expect(root.textContent).toContain('1,204 messages, 12 events, 1 contact and 2 filters')
  expect(root.textContent).toContain('2 KB. Available until Mar 11, 2026')
})

it('shows only the latest export, even when an older one can still be downloaded', () => {
  state.listing = {
    is_available: true,
    rows: [
      exported({ name: 'aex3', status: 'Cancelled' }),
      exported({ name: 'aex2', is_downloadable: true, expires_at: '2026-03-11 10:05:00' }),
    ],
  }
  const root = mount()

  expect(root.querySelector('[aria-label="Latest export"]')?.textContent).toContain('Cancelled')
  expect(root.textContent).toContain('Cancelled before it was ready')
  expect(root.querySelectorAll('a[download]')).toHaveLength(0)
})

it('shows how far an export under way is, and cancels it once the person agrees', async () => {
  state.listing = {
    is_available: true,
    rows: [
      exported({
        status: 'In Progress',
        stage: 'Reading',
        progress: 20,
        messages_found: 5000,
        messages_read: 2000,
      }),
    ],
  }
  const root = mount()

  expect(status(root)).toBe('Step 1 of 2: reading leo@example.com.')
  expect(root.textContent).toContain('2,000 of 5,000 messages read')
  expect(root.querySelector('[aria-label="Mail"]')).toBeNull()
  expect(root.querySelector('a[download]')).toBeNull()

  state.confirm.mockResolvedValueOnce(false)
  button(root, 'Cancel export').click()
  await settle()
  expect(state.cancel).not.toHaveBeenCalled()

  state.confirm.mockResolvedValueOnce(true)
  button(root, 'Cancel export').click()
  await settle()
  expect(state.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Cancel this export?', destructive: true }),
  )
  expect(state.cancel).toHaveBeenCalledWith({ name: 'aex1' })
})

it('says why the last export failed and what to do next', () => {
  state.listing = { is_available: true, rows: [exported({ status: 'Failed', failure: 'No Room' })] }
  const root = mount()

  expect(status(root)).toBe(
    'Suite doesn’t have space to finish this export. Start a new export later to try again.',
  )
  expect(button(root, 'Start export').disabled).toBe(false)
})

it('says Suite will try a failed export again while it has tries left', () => {
  state.listing = {
    is_available: true,
    rows: [exported({ status: 'Failed', failure: 'Unexpected', retries_left: 2 })],
  }
  const root = mount()

  expect(status(root)).toBe('The export stopped. Suite will try again in a few minutes.')
})

it('offers nothing to start on a server that cannot export', () => {
  state.listing = { is_available: false, rows: [] }
  const root = mount()

  expect(status(root)).toBe('Exporting isn’t available on this server.')
  expect(root.querySelector('button')).toBeNull()
  expect(root.querySelector('input')).toBeNull()
})
