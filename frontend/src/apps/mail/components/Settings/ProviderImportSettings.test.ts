import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, reactive } from 'vue'

import GmailLogo from '@/apps/mail/components/Icons/GmailLogo.vue'
import ICloudLogo from '@/apps/mail/components/Icons/ICloudLogo.vue'
import YahooLogo from '@/apps/mail/components/Icons/YahooLogo.vue'
import { requireTestElement } from '@/platform/testing/dom'

import ProviderImportSettings from './ProviderImportSettings.vue'

const state = vi.hoisted(() => {
  const rows: Record<string, unknown>[] = []
  const options: Record<string, unknown[] | undefined> = {}
  return {
    start: vi.fn(),
    resume: vi.fn(),
    cancel: vi.fn(),
    confirm: vi.fn(),
    listing: { is_available: true, rows },
    options,
  }
})
vi.mock('@/apps/mail/socket', () => ({ useMailSocket: () => ({ on: vi.fn(), off: vi.fn() }) }))
vi.mock('@/platform/feedback', () => ({ confirm: state.confirm, failureText: () => '' }))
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
  FormLabel: defineComponent({
    props: { label: { type: String, default: '' } },
    setup: (props) => () => h('label', props.label),
  }),
  Alert: defineComponent({
    props: { title: { type: String, default: '' } },
    setup: (props) => () => h('p', { role: 'status' }, props.title),
  }),
  FormControl: defineComponent({
    props: {
      label: { type: String, default: '' },
      modelValue: { type: null, default: '' },
      options: { type: Array, default: undefined },
    },
    emits: ['update:modelValue'],
    setup: (props, { emit, slots }) => {
      return () => {
        state.options[props.label] = props.options
        const input = h('input', {
          'aria-label': props.label,
          value: props.modelValue,
          onInput: (event: Event) => {
            if (event.target instanceof HTMLInputElement)
              emit('update:modelValue', event.target.value)
          },
        })
        return slots.description ? [input, h('p', slots.description())] : input
      }
    },
  }),
  Progress: defineComponent({
    props: { value: { type: Number, default: 0 } },
    setup: (props) => () => h('progress', { value: props.value, max: 100 }),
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

const failed = {
  name: 'imp1',
  status: 'Failed',
  failure: 'Provider Refused',
  can_resume: true,
  source: 'IMAP',
  provider: 'Gmail',
  email_address: 'leo@gmail.com',
  stage: '',
  results: [{ type: 'Emails', copied: 0, skipped: 0, failed: 0 }],
}

class FakeUpload {
  static readonly DONE = 4
  static sent: { endpoint: string; form: FormData }[] = []
  readonly upload = { addEventListener: () => {} }
  readonly readyState = FakeUpload.DONE
  readonly status = 200
  readonly responseText = JSON.stringify({
    message: {
      name: 'f1',
      file_name: 'takeout.zip',
      file_url: '/private/files/takeout.zip',
      is_private: 1,
    },
  })
  onreadystatechange = () => {}
  private endpoint = ''
  addEventListener() {}
  setRequestHeader() {}
  open(_method: string, endpoint: string) {
    this.endpoint = endpoint
  }
  send(form: FormData) {
    FakeUpload.sent.push({ endpoint: this.endpoint, form })
    this.onreadystatechange()
  }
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

function labels(root: HTMLElement) {
  return Array.from(root.querySelectorAll('input:not([type="file"])'), (entry) =>
    entry.getAttribute('aria-label'),
  )
}

const status = (root: HTMLElement) => root.querySelector('[role="status"]')?.textContent

function button(root: HTMLElement, label: string) {
  const found = Array.from(root.querySelectorAll('button')).find(
    (entry) => entry.textContent === label,
  )
  return requireTestElement(found, HTMLButtonElement)
}

beforeEach(() => {
  window.__ = (text: string) => text
  FakeUpload.sent = []
  vi.stubGlobal('XMLHttpRequest', FakeUpload)
  state.listing = { is_available: true, rows: [] }
  for (const run of [state.start, state.resume, state.cancel, state.confirm]) run.mockReset()
})
afterEach(() => {
  app.unmount()
  vi.unstubAllGlobals()
})

it('links to the history of imports, whether one is running or not', async () => {
  const history = (root: HTMLElement) =>
    Array.from(root.querySelectorAll('a'))
      .find((link) => link.textContent === 'View history')
      ?.getAttribute('href')

  expect(history(mount())).toBe('/mail/imports-exports?tab=import')
  app.unmount()

  state.listing = { is_available: true, rows: [{ ...failed, status: 'In Progress', failure: '' }] }
  expect(history(mount())).toBe('/mail/imports-exports?tab=import')
})

it('starts an import from a named provider without sending a server of its own', async () => {
  const root = mount()
  const icons = state.options['Import from']?.map((option) =>
    option && typeof option === 'object' && 'icon' in option ? option.icon : undefined,
  )
  expect(icons).toEqual([GmailLogo, ICloudLogo, YahooLogo, 'lucide-server'])
  expect(button(root, 'Start import').disabled).toBe(true)
  const guide = () => root.querySelector('a[target="_blank"]')?.getAttribute('href')
  expect(guide()).toBe('https://support.google.com/accounts/answer/185833')
  for (const [provider, href] of [
    ['iCloud', 'https://support.apple.com/en-us/102654'],
    ['Yahoo', 'https://help.yahoo.com/kb/SLN15241.html'],
    ['Other', undefined],
    ['Gmail', 'https://support.google.com/accounts/answer/185833'],
  ]) {
    await type(root, 'Import from', provider ?? '')
    expect(guide()).toBe(href)
  }

  await type(root, 'Email address', 'leo@gmail.com')
  await type(root, 'App password', 'abcd efgh ijkl mnop')
  button(root, 'Start import').click()
  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(state.start).toHaveBeenCalledWith({
    account: 'personal',
    source: 'IMAP',
    provider: 'Gmail',
    email_address: 'leo@gmail.com',
    password: 'abcd efgh ijkl mnop',
    host: null,
    port: null,
    url: null,
  })
})

it('asks each kind of server for what it needs, and sends only that', async () => {
  const root = mount()
  const started = async () => {
    await type(root, 'App password', 'app password')
    button(root, 'Start import').click()
    await new Promise((resolve) => setTimeout(resolve, 0))
    return state.start.mock.lastCall?.[0]
  }

  await type(root, 'What to import', 'CalDAV')
  expect(labels(root)).toEqual(['What to import', 'Import from', 'Email address', 'App password'])
  await type(root, 'Email address', 'leo@icloud.com')
  expect(await started()).toEqual({
    account: 'personal',
    source: 'CalDAV',
    provider: 'iCloud',
    email_address: 'leo@icloud.com',
    password: 'app password',
    host: null,
    port: null,
    url: null,
  })

  await type(root, 'What to import', 'CardDAV')
  await type(root, 'Import from', 'Other')
  expect(labels(root)).toEqual([
    'What to import',
    'Import from',
    'Server address',
    'Email address or user name',
    'App password',
  ])
  await type(root, 'Email address or user name', 'leo')
  await type(root, 'App password', 'app password')
  expect(button(root, 'Start import').disabled).toBe(true)
  await type(root, 'Server address', 'https://dav.example.com/leo/')
  expect(await started()).toMatchObject({
    source: 'CardDAV',
    provider: 'Other',
    email_address: 'leo',
    host: null,
    port: null,
    url: 'https://dav.example.com/leo/',
  })

  await type(root, 'What to import', 'ManageSieve')
  expect(labels(root)).toEqual([
    'What to import',
    'Filter server',
    'Port',
    'Email address or user name',
    'App password',
  ])
  await type(root, 'App password', 'app password')
  expect(button(root, 'Start import').disabled).toBe(true)
  await type(root, 'Filter server', 'mail.example.com')
  expect(await started()).toMatchObject({
    source: 'ManageSieve',
    provider: 'Other',
    host: 'mail.example.com',
    port: 4190,
    url: null,
  })
})

it('takes an uploaded archive in place of a sign-in', async () => {
  const root = mount()

  await type(root, 'What to import', 'Takeout')
  expect(labels(root)).toEqual(['What to import'])
  expect(button(root, 'Start import').disabled).toBe(true)

  const picker = requireTestElement(root.querySelector('input[type="file"]'), HTMLInputElement)
  expect(picker.accept).toBe('.zip,.tgz,.tar.gz')
  const archive = new File(['zip'], 'takeout.zip')
  Object.defineProperty(picker, 'files', { value: [archive], configurable: true })
  picker.dispatchEvent(new Event('change'))
  await new Promise((resolve) => setTimeout(resolve, 0))
  const sent = FakeUpload.sent.map(({ endpoint, form }) => {
    const file = form.get('file')
    return [endpoint, form.get('is_private'), file instanceof File && file.name]
  })
  expect(sent).toEqual([
    ['/api/method/suite.mail.api.provider_imports.upload_provider_import_file', '1', 'takeout.zip'],
  ])

  button(root, 'Start import').click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(state.start).toHaveBeenCalledWith({
    account: 'personal',
    source: 'Takeout',
    file: '/private/files/takeout.zip',
  })
})

it('shows a source without a count by its step alone', () => {
  const running = { ...failed, status: 'In Progress', failure: '', can_resume: false, progress: 0 }
  const reading = { ...running, stage: 'Reading', messages_found: 0, seconds_left: null }
  state.listing.rows = [{ ...reading, source: 'CardDAV', provider: 'Yahoo' }]
  const contacts = mount()
  expect(status(contacts)).toBe(
    'Step 1 of 2: reading your contacts from Yahoo. A large account can take hours.',
  )
  app.unmount()

  state.listing.rows = [{ ...reading, source: 'Takeout', provider: 'Other', email_address: '' }]
  const takeout = mount()
  expect(status(takeout)).toBe(
    'Step 1 of 2: reading your Google Takeout archive. A large archive can take hours.',
  )
  app.unmount()

  state.listing.rows = [{ ...reading, source: 'IMAP' }]
  expect(status(mount())).toContain('Counting your messages.')
})

it('says what an import brought and left behind, by type of item', () => {
  const results = [
    { type: 'Mailboxes', copied: 2, skipped: 5, failed: 1 },
    { type: 'Emails', copied: 1204, skipped: 3, failed: 2 },
    { type: 'Calendars', copied: 1, skipped: 0, failed: 0 },
    { type: 'Calendar events', copied: 12, skipped: 0, failed: 0 },
    { type: 'Address books', copied: 0, skipped: 1, failed: 0 },
    { type: 'Contact cards', copied: 80, skipped: 4, failed: 1 },
    { type: 'Sieve scripts', copied: 0, skipped: 0, failed: 0 },
  ]
  const takeout = { ...failed, source: 'Takeout', provider: 'Other', email_address: '', results }
  state.listing.rows = [{ ...takeout, status: 'Completed', failure: '', can_resume: false }]
  const completed = mount()
  expect(status(completed)).toBeUndefined()
  expect(labels(completed)).toContain('What to import')
  app.unmount()

  state.listing.rows = [{ ...takeout, failure: 'Incomplete', retries_left: 0, can_resume: false }]
  const incomplete = mount()
  expect(status(incomplete)).toBe(
    '2 messages and 1 contact couldn’t be copied. Start a new import to try again: what is already here is skipped.',
  )
  expect(labels(incomplete)).toEqual([
    'What to import',
    'Import from',
    'Email address',
    'App password',
  ])
  expect(button(incomplete, 'Start import')).toBeTruthy()
  app.unmount()

  state.listing.rows = [{ ...takeout, failure: 'Timed Out', retries_left: 2 }]
  const waiting = mount()
  expect(labels(waiting)).toEqual([])
  expect(button(waiting, 'Resume import').disabled).toBe(false)
})

it('shows how far a running import is, and the time left once there is one, in place of the form', async () => {
  const running = { ...failed, status: 'In Progress', failure: '', stage: 'Reading' }
  state.listing.rows = [
    { ...running, progress: 12, messages_found: 5000, messages_read: 1204, seconds_left: null },
  ]
  const reading = mount()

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
  const buttons = (root: HTMLElement) =>
    Array.from(root.querySelectorAll('button'), (entry) => entry.textContent)

  state.listing.rows = [{ ...failed, failure: 'Timed Out', retries_left: 2 }]
  const retrying = mount()
  expect(status(retrying)).toBe('The import ran out of time. Suite will carry on in a few minutes.')
  expect(buttons(retrying)).toEqual(['Resume import'])
  expect(button(retrying, 'Resume import').disabled).toBe(false)
  app.unmount()

  state.listing.rows = [{ ...failed, failure: 'Timed Out', retries_left: 0 }]
  const spent = mount()
  expect(status(spent)).toBe('The import ran out of time. Resume to carry on where it stopped.')
  expect(button(spent, 'Resume import').disabled).toBe(true)
  app.unmount()

  state.listing.rows = [
    { ...failed, status: 'Cancelled', failure: '', retries_left: 0, can_resume: false },
  ]
  const cancelled = mount()
  expect(status(cancelled)).toBeUndefined()
  expect(buttons(cancelled)).toEqual(['Start import'])
})

it('offers nothing to start on a site that cannot import', () => {
  state.listing = { is_available: false, rows: [] }
  const root = mount()

  expect(root.querySelector('button')).toBeNull()
  expect(root.querySelector('input')).toBeNull()
})
