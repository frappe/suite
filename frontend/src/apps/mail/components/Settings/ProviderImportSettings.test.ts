import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, reactive } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import ProviderImportSettings from './ProviderImportSettings.vue'

const state = vi.hoisted(() => {
  const rows: Record<string, unknown>[] = []
  return {
    start: vi.fn(),
    resume: vi.fn(),
    cancel: vi.fn(),
    confirm: vi.fn(),
    listing: { is_available: true, rows },
  }
})
vi.mock('@/apps/mail/socket', () => ({ useMailSocket: () => ({ on: vi.fn(), off: vi.fn() }) }))
vi.mock('@/platform/feedback', () => ({ confirm: state.confirm }))
vi.mock('@/apps/mail/stores/user', () => ({ userStore: () => ({ accountId: 'personal' }) }))
vi.mock('@/api', async () => {
  const { api } = await import('@/apps/mail/client/generated')
  const { fakeMutation } = await import('@/platform/testing/mutations')
  const runs = new Map<unknown, (input: unknown) => unknown>([
    [api.providerImports.start, state.start],
    [api.providerImports.resume, state.resume],
    [api.providerImports.cancel, state.cancel],
  ])
  return {
    api: { mail: api },
    useQuery: () => reactive({ data: state.listing, refetch: async () => {} }),
    useMutation: (reference: unknown) => fakeMutation(runs.get(reference)!, vi.fn()),
  }
})
vi.mock('frappe-ui', () => ({
  ErrorMessage: { render: () => null },
  Alert: defineComponent({
    props: { title: { type: String, default: '' } },
    setup: (props) => () => h('p', { role: 'status' }, props.title),
  }),
  FormControl: defineComponent({
    props: { label: { type: String, default: '' }, modelValue: { type: null, default: '' } },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => {
      return () =>
        h('input', {
          'aria-label': props.label,
          value: props.modelValue,
          onInput: (event: Event) => {
            if (event.target instanceof HTMLInputElement)
              emit('update:modelValue', event.target.value)
          },
        })
    },
  }),
  Progress: defineComponent({
    props: { value: { type: Number, default: 0 } },
    setup: (props) => () => h('progress', { value: props.value, max: 100 }),
  }),
  Button: defineComponent({
    props: { label: { type: String, default: '' }, disabled: Boolean, loading: Boolean },
    setup: (props) => () => h('button', { disabled: props.disabled || props.loading }, props.label),
  }),
}))

const failed = {
  name: 'imp1',
  status: 'Failed',
  failure: 'Provider Refused',
  provider: 'Gmail',
  email_address: 'leo@gmail.com',
  stage: '',
  messages_copied: 0,
  messages_skipped: 0,
  messages_failed: 0,
}

let app: ReturnType<typeof createApp>
function mount() {
  const root = document.createElement('div')
  app = createApp(ProviderImportSettings)
  app.mount(root)
  return root
}

async function type(root: HTMLElement, label: string, text: string) {
  const input = requireTestElement(root.querySelector(`[aria-label="${label}"]`), HTMLInputElement)
  input.value = text
  input.dispatchEvent(new Event('input'))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function button(root: HTMLElement, label: string) {
  const found = Array.from(root.querySelectorAll('button')).find(
    (entry) => entry.textContent === label,
  )
  return requireTestElement(found, HTMLButtonElement)
}

beforeEach(() => {
  window.__ = (text: string) => text
  state.listing = { is_available: true, rows: [] }
  for (const run of [state.start, state.resume, state.cancel, state.confirm]) run.mockReset()
})
afterEach(() => app.unmount())

it('starts an import from a named provider without sending a server of its own', async () => {
  const root = mount()
  expect(button(root, 'Start import').disabled).toBe(true)

  await type(root, 'Email address', 'leo@gmail.com')
  await type(root, 'App password', 'abcd efgh ijkl mnop')
  button(root, 'Start import').click()
  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(state.start).toHaveBeenCalledWith({
    account: 'personal',
    provider: 'Gmail',
    email_address: 'leo@gmail.com',
    password: 'abcd efgh ijkl mnop',
    host: null,
    port: null,
  })
})

it('shows how far a running import is, and the time left once there is one, in place of the form', async () => {
  const running = { ...failed, status: 'In Progress', failure: '', stage: 'Reading' }
  state.listing.rows = [
    { ...running, progress: 12, messages_found: 5000, messages_read: 1204, seconds_left: null },
  ]
  const reading = mount()
  const status = (root: HTMLElement) => root.querySelector('[role="status"]')?.textContent

  expect(status(reading)).toContain('Step 1 of 2: reading your mail from Gmail.')
  expect(status(reading)).toContain('1,204 of 5,000 messages read. A large account can take hours.')
  expect(reading.querySelector('progress')?.value).toBe(12)
  expect(reading.querySelector('input')).toBeNull()
  expect(Array.from(reading.querySelectorAll('button'), (entry) => entry.textContent)).toEqual([
    'Cancel import',
  ])
  state.confirm.mockResolvedValueOnce(false)
  button(reading, 'Cancel import').click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(state.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Cancel this import?', destructive: true }),
  )
  expect(state.cancel).not.toHaveBeenCalled()

  state.confirm.mockResolvedValueOnce(true)
  button(reading, 'Cancel import').click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(state.cancel).toHaveBeenCalledWith({ name: 'imp1' })
  app.unmount()

  state.listing.rows = [
    {
      ...running,
      stage: 'Copying',
      progress: 80,
      messages_found: 5000,
      messages_read: 5000,
      messages_written: 3000,
      seconds_left: 700,
    },
  ]
  const copying = mount()

  expect(status(copying)).toContain('Step 2 of 2: copying your mail into this account.')
  expect(status(copying)).toContain(
    '3,000 of 5,000 messages copied. About 12 minutes left in this step.',
  )
  expect(copying.querySelector('progress')?.value).toBe(80)
})

it('resumes a refused sign-in only once the app password is entered again', async () => {
  state.listing.rows = [failed]
  const root = mount()
  expect(button(root, 'Resume import').disabled).toBe(true)

  await type(root, 'App password', 'new app password')
  button(root, 'Resume import').click()
  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(state.resume).toHaveBeenCalledWith({ name: 'imp1', password: 'new app password' })
})

it('says what comes next for an import that ended early, and never offers to remove it', () => {
  const status = (root: HTMLElement) => root.querySelector('[role="status"]')?.textContent
  const labels = (root: HTMLElement) =>
    Array.from(root.querySelectorAll('button'), (entry) => entry.textContent)

  state.listing.rows = [{ ...failed, failure: 'Timed Out', retries_left: 2 }]
  const retrying = mount()
  expect(status(retrying)).toBe('The import ran out of time. Suite will carry on in a few minutes.')
  expect(labels(retrying)).toEqual(['Resume import'])
  expect(button(retrying, 'Resume import').disabled).toBe(false)
  app.unmount()

  state.listing.rows = [{ ...failed, failure: 'Timed Out', retries_left: 0 }]
  const spent = mount()
  expect(status(spent)).toBe('The import ran out of time. Resume to carry on where it stopped.')
  expect(button(spent, 'Resume import').disabled).toBe(true)
  app.unmount()

  state.listing.rows = [{ ...failed, status: 'Cancelled', failure: '', retries_left: 0 }]
  const cancelled = mount()
  expect(status(cancelled)).toBe(
    'The import was cancelled. Mail already copied stays in this account.',
  )
  expect(labels(cancelled)).toEqual(['Start import'])
})

it('offers nothing to start on a site that cannot import', () => {
  state.listing = { is_available: false, rows: [] }
  const root = mount()

  expect(root.querySelector('button')).toBeNull()
  expect(root.querySelector('input')).toBeNull()
})
