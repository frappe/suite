import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'

import GmailLogo from '@/apps/mail/components/Icons/GmailLogo.vue'
import ICloudLogo from '@/apps/mail/components/Icons/ICloudLogo.vue'
import YahooLogo from '@/apps/mail/components/Icons/YahooLogo.vue'
import { requireTestElement } from '@/platform/testing/dom'

import AccountImportSettings from './AccountImportSettings.vue'

interface Listing {
  is_available: boolean
  sources: Record<string, unknown>[]
  redirect_uri: string
  rows: Record<string, unknown>[]
}
interface Query {
  data: Listing | undefined
  error: Error | null
  input: unknown
}
interface Server {
  uploaded: { reference: string; input: Record<string, unknown>; signal?: AbortSignal }[]
  held?: Promise<void>
  listing?: Listing
  error: Error | null
  query?: Query
  accounts: { id: string; _name: string }[]
  accountId: string
  options: Record<string, unknown[] | undefined>
}

const state = vi.hoisted(() => {
  const server: Server = { uploaded: [], error: null, accounts: [], accountId: '', options: {} }
  return {
    start: vi.fn(),
    signIn: vi.fn(),
    resume: vi.fn(),
    cancel: vi.fn(),
    confirm: vi.fn(),
    refetch: vi.fn(),
    ...server,
  }
})
vi.mock('@/apps/mail/socket', () => ({ useMailSocket: () => ({ on: vi.fn(), off: vi.fn() }) }))
vi.mock('@/platform/feedback', () => ({
  confirm: state.confirm,
  failureText: (error: Error) => error.message,
}))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({
    accountId: state.accountId,
    userResource: { data: { accounts: state.accounts } },
  }),
}))
vi.mock('@/api', async () => {
  const { computed, reactive } = await import('vue')
  const { api } = await import('@/apps/mail/client/generated')
  const { fakeMutation } = await import('@/platform/testing/mutations')
  const runs = new Map<unknown, (input: unknown) => unknown>([
    [api.accountImports.start, state.start],
    [api.accountImports.signIn, state.signIn],
    [api.accountImports.resume, state.resume],
    [api.accountImports.cancel, state.cancel],
  ])
  const uploads = new Map<unknown, string>([
    [api.accountImports.uploads.create, 'create'],
    [api.accountImports.uploads.chunk, 'chunk'],
  ])
  return {
    api: { mail: api },
    client: {
      mutation: async (
        reference: unknown,
        input: Record<string, unknown>,
        options?: { signal?: AbortSignal },
      ) => {
        const kind = uploads.get(reference) ?? 'unknown'
        state.uploaded.push({ reference: kind, input, signal: options?.signal })
        if (kind === 'chunk') await state.held
        const chunk = input.chunk instanceof Blob ? input.chunk.size : 0
        return { upload_id: 'u1', received: Number(input.offset ?? 0) + chunk }
      },
    },
    useQuery: (_reference: unknown, input: () => unknown) => {
      const query = reactive({
        data: state.listing,
        error: state.error,
        refetch: state.refetch,
        input: computed(input),
      })
      state.query = query
      return query
    },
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
  Alert: defineComponent({
    props: { title: { type: String, default: '' } },
    setup: (props) => () => h('p', { role: 'status' }, props.title),
  }),
  FormControl: defineComponent({
    props: {
      label: { type: String, default: '' },
      description: { type: String, default: undefined },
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
        const description = slots.description?.() ?? props.description
        return description ? [input, h('p', description)] : input
      }
    },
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

const OWN_SERVER = ['Password', 'OAuth', 'Access Token']
const named = (...providers: string[]) =>
  providers.map((provider) => ({ provider, authentications: ['Password'] }))
const server = (source: string, providers: unknown[], default_port: number | null) => ({
  source,
  providers,
  authentications: OWN_SERVER,
  default_port,
  is_upload: false,
})
const upload = (source: string) => ({
  source,
  providers: [],
  authentications: [],
  default_port: null,
  is_upload: true,
})
const SOURCES = [
  server('IMAP', named('Gmail', 'iCloud', 'Yahoo'), 993),
  server('CalDAV', named('iCloud', 'Yahoo'), null),
  server('CardDAV', named('iCloud', 'Yahoo'), null),
  server('ManageSieve', [], 4190),
  upload('Maildir'),
  upload('Takeout'),
]
const REDIRECT_URI = 'https://suite.example.com/api/method/sign-in'
const listing = (
  rows: Record<string, unknown>[] = [],
  sources: Record<string, unknown>[] = SOURCES,
) => ({
  is_available: true,
  sources,
  redirect_uri: REDIRECT_URI,
  rows,
})

const failed = {
  name: 'imp1',
  account: 'personal',
  status: 'Failed',
  failure: 'Provider Refused',
  can_resume: true,
  is_upload: false,
  source: 'IMAP',
  provider: 'Gmail',
  authentication: 'Password',
  email_address: 'leo@gmail.com',
  stage: '',
  results: [{ type: 'Emails', copied: 0, skipped: 0, failed: 0 }],
}
const running = { ...failed, status: 'In Progress', failure: '', can_resume: false }

let app: ReturnType<typeof createApp>
const handled: unknown[] = []
function mount() {
  const root = document.createElement('div')
  app = createApp(AccountImportSettings)
  app.config.errorHandler = (error) => void handled.push(error)
  app.mount(root)
  return root
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

async function type(root: HTMLElement, label: string, text: string) {
  const input = requireTestElement(root.querySelector(`[aria-label="${label}"]`), HTMLInputElement)
  input.value = text
  input.dispatchEvent(new Event('input'))
  await settle()
}

async function pick(root: HTMLElement, file: File) {
  const picker = requireTestElement(root.querySelector('input[type="file"]'), HTMLInputElement)
  Object.defineProperty(picker, 'files', { value: [file], configurable: true })
  picker.dispatchEvent(new Event('change'))
  await settle()
  return picker
}

const isShown = (element: Element) => !element.closest('[style*="display: none"]')

function labels(root: HTMLElement) {
  return Array.from(root.querySelectorAll('input:not([type="file"])'))
    .filter(isShown)
    .map((entry) => entry.getAttribute('aria-label'))
}

const shownFile = (root: HTMLElement) =>
  root.querySelector('input[type="file"] ~ div span')?.textContent

const status = (root: HTMLElement) => root.querySelector('[role="status"]')?.textContent
const alert = (root: HTMLElement) => root.querySelector('[role="alert"]')?.textContent
const buttons = (root: HTMLElement) =>
  Array.from(root.querySelectorAll('button'), (entry) => entry.textContent)

function button(root: HTMLElement, label: string) {
  const found = Array.from(root.querySelectorAll('button')).find(
    (entry) => entry.textContent === label,
  )
  return requireTestElement(found, HTMLButtonElement)
}

beforeEach(() => {
  window.__ = (text: string) => text
  state.uploaded = []
  state.held = undefined
  state.listing = listing()
  state.error = null
  state.accounts = [{ id: 'personal', _name: 'leo@example.com' }]
  state.accountId = 'personal'
  for (const run of [
    state.start,
    state.signIn,
    state.resume,
    state.cancel,
    state.confirm,
    state.refetch,
  ])
    run.mockReset()
  state.refetch.mockResolvedValue(undefined)
})
afterEach(() => {
  const unexpected = handled.splice(0)
  app.unmount()
  vi.unstubAllGlobals()
  if (unexpected.length) throw unexpected[0]
})

it('links to the history of imports, whether one is running or not', async () => {
  const history = (root: HTMLElement) =>
    Array.from(root.querySelectorAll('a'))
      .find((link) => link.textContent === 'View history')
      ?.getAttribute('href')

  expect(history(mount())).toBe('/mail/imports-exports?tab=import')
  app.unmount()

  state.listing = listing([running])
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
  await settle()

  expect(state.start).toHaveBeenCalledWith({
    account: 'personal',
    source: 'IMAP',
    provider: 'Gmail',
    authentication: 'Password',
    email_address: 'leo@gmail.com',
    act_as: null,
    password: 'abcd efgh ijkl mnop',
    host: null,
    port: null,
    url: null,
  })
})

it('asks each kind of server for what it needs, and sends only that', async () => {
  const root = mount()
  const takeoutHint = 'To bring calendars from Google, import a Google Takeout archive.'
  const started = async () => {
    await type(root, 'App password', 'app password')
    button(root, 'Start import').click()
    await settle()
    return state.start.mock.lastCall?.[0]
  }
  expect(root.textContent).not.toContain(takeoutHint)

  await type(root, 'What to import', 'CalDAV')
  expect(labels(root)).toEqual(['What to import', 'Import from', 'Email address', 'App password'])
  expect(root.textContent).toContain(takeoutHint)
  await type(root, 'Email address', 'leo@icloud.com')
  expect(await started()).toEqual({
    account: 'personal',
    source: 'CalDAV',
    provider: 'iCloud',
    authentication: 'Password',
    email_address: 'leo@icloud.com',
    act_as: null,
    password: 'app password',
    host: null,
    port: null,
    url: null,
  })

  await type(root, 'What to import', 'CardDAV')
  expect(root.textContent).toContain(
    'To bring contacts from Google, import a Google Takeout archive.',
  )
  await type(root, 'Import from', 'Other')
  expect(labels(root)).toEqual([
    'What to import',
    'Import from',
    'Sign in with',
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
    'Sign in with',
    'Filter server',
    'Port',
    'Email address or user name',
    'Mailbox to import',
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

it('offers the sources, providers and ports the server names', async () => {
  state.listing = {
    ...listing(),
    sources: [server('IMAP', named('iCloud'), 143), upload('Takeout')],
  }
  const root = mount()

  expect(state.options['What to import']?.map((option) => Object(option).value)).toEqual([
    'IMAP',
    'Takeout',
  ])
  expect(state.options['Import from']?.map((option) => Object(option).value)).toEqual([
    'iCloud',
    'Other',
  ])
  await type(root, 'Import from', 'Other')
  expect(
    requireTestElement(root.querySelector('[aria-label="Port"]'), HTMLInputElement).value,
  ).toBe('143')
  await type(root, 'What to import', 'Takeout')
  expect(root.querySelector('input[type="file"]')).not.toBeNull()
})

const SIGNED_IN_SOURCES = [
  server(
    'IMAP',
    [
      { provider: 'Gmail', authentications: ['OAuth', 'Password', 'Service Account'] },
      { provider: 'Outlook', authentications: ['OAuth'] },
    ],
    993,
  ),
  server('CalDAV', [{ provider: 'Gmail', authentications: ['OAuth'] }], null),
]

function openedWindow() {
  const opened = { opener: window, location: { replace: vi.fn() }, close: vi.fn() }
  vi.stubGlobal('open', vi.fn().mockReturnValue(opened))
  return opened
}

it('signs in at a named provider in a window of its own, asking for nothing else', async () => {
  state.listing = listing([], SIGNED_IN_SOURCES)
  const root = mount()
  const opened = openedWindow()
  state.signIn.mockResolvedValue({ authorize_url: 'https://accounts.google.com/sign-in' })

  expect(state.options['Sign in with']).toEqual([
    { label: 'Sign in with Gmail', value: 'OAuth' },
    { label: 'App password', value: 'Password' },
    { label: 'Service account key', value: 'Service Account' },
  ])
  expect(labels(root)).toEqual(['What to import', 'Import from', 'Sign in with'])
  expect(buttons(root)).toEqual(['Sign in with Gmail'])
  button(root, 'Sign in with Gmail').click()
  await settle()

  expect(state.signIn).toHaveBeenCalledWith({
    account: 'personal',
    source: 'IMAP',
    provider: 'Gmail',
    email_address: null,
    host: null,
    port: null,
    url: null,
  })
  expect(window.open).toHaveBeenCalledWith('', '_blank')
  expect(opened.opener).toBeNull()
  expect(opened.location.replace).toHaveBeenCalledWith('https://accounts.google.com/sign-in')
  expect(root.textContent).toContain('Finish signing in in the window that opened.')
  expect(state.start).not.toHaveBeenCalled()

  await type(root, 'Import from', 'Outlook')
  expect(labels(root)).toEqual(['What to import', 'Import from'])
  const refusal = new Error('This account already has an import under way.')
  state.signIn.mockRejectedValue(refusal)
  button(root, 'Sign in with Outlook').click()
  await settle()

  expect(opened.close).toHaveBeenCalledOnce()
  expect(alert(root)).toBe('This account already has an import under way.')
  expect(handled.splice(0)).toEqual([refusal])
  await type(root, 'What to import', 'CalDAV')
  expect(buttons(root)).toEqual(['Sign in with Gmail'])
  expect(root.textContent).not.toContain('Google Takeout')
})

it('asks a server of one’s own for its OAuth client, and says where it must send people back', async () => {
  const root = mount()
  const opened = openedWindow()
  state.signIn.mockResolvedValue({ authorize_url: 'https://id.example.com/authorize?state=s' })
  await type(root, 'Import from', 'Other')
  await type(root, 'Sign in with', 'OAuth')

  expect(labels(root)).toEqual([
    'What to import',
    'Import from',
    'Sign in with',
    'IMAP server',
    'Port',
    'Email address or user name',
    'Authorization URL',
    'Token URL',
    'Client ID',
    'Client secret',
    'Scopes',
  ])
  expect(root.textContent).toContain(REDIRECT_URI)
  await type(root, 'IMAP server', 'mail.example.com')
  await type(root, 'Email address or user name', 'leo')
  await type(root, 'Authorization URL', 'https://id.example.com/authorize')
  await type(root, 'Token URL', 'https://id.example.com/token')
  expect(button(root, 'OAuth sign-in').disabled).toBe(true)
  await type(root, 'Client ID', 'suite-import')
  await type(root, 'Client secret', 'a secret')
  button(root, 'OAuth sign-in').click()
  await settle()

  expect(state.signIn).toHaveBeenCalledWith({
    account: 'personal',
    source: 'IMAP',
    provider: 'Other',
    email_address: 'leo',
    host: 'mail.example.com',
    port: 993,
    url: null,
    authorization_url: 'https://id.example.com/authorize',
    token_url: 'https://id.example.com/token',
    client_id: 'suite-import',
    client_secret: 'a secret',
    scope: '',
  })
  expect(opened.location.replace).toHaveBeenCalledWith('https://id.example.com/authorize?state=s')
  expect(
    requireTestElement(root.querySelector('[aria-label="Client secret"]'), HTMLInputElement).value,
  ).toBe('')
})

it('takes an access token, a master user’s password or a service account key in place of an app password', async () => {
  state.listing = listing([], SIGNED_IN_SOURCES)
  const root = mount()
  const started = async () => {
    button(root, 'Start import').click()
    await settle()
    return state.start.mock.lastCall?.[0]
  }

  await type(root, 'Sign in with', 'Service Account')
  expect(labels(root)).toEqual(['What to import', 'Import from', 'Sign in with', 'Email address'])
  await type(root, 'Email address', 'leo@example.com')
  expect(button(root, 'Start import').disabled).toBe(true)
  await pick(root, new File(['{"type": "service_account"}'], 'key.json'))
  expect(await started()).toMatchObject({
    provider: 'Gmail',
    authentication: 'Service Account',
    email_address: 'leo@example.com',
    password: '{"type": "service_account"}',
  })

  await type(root, 'Import from', 'Other')
  await type(root, 'IMAP server', 'mail.example.com')
  await type(root, 'Email address or user name', 'master')
  await type(root, 'Mailbox to import', 'leo@example.com')
  await type(root, 'App password', 'the master password')
  expect(await started()).toMatchObject({
    authentication: 'Password',
    email_address: 'master',
    act_as: 'leo@example.com',
    password: 'the master password',
  })

  await type(root, 'Sign in with', 'Access Token')
  expect(labels(root)).not.toContain('Mailbox to import')
  expect(button(root, 'Start import').disabled).toBe(true)
  await type(root, 'Access token', 'a token')
  expect(await started()).toMatchObject({
    authentication: 'Access Token',
    act_as: null,
    password: 'a token',
  })
})

it('asks again for what a refused import signed in with, and for a new import after an OAuth sign-in', async () => {
  state.listing = listing([{ ...failed, authentication: 'Access Token' }])
  let root = mount()
  expect(status(root)).toBe(
    'Couldn’t sign in as leo@gmail.com. The access token may have run out: enter a new one.',
  )
  expect(button(root, 'Resume import').disabled).toBe(true)
  await type(root, 'Access token', 'a new token')
  button(root, 'Resume import').click()
  await settle()
  expect(state.resume).toHaveBeenCalledWith({ name: 'imp1', password: 'a new token' })
  app.unmount()

  state.listing = listing([{ ...failed, authentication: 'Service Account' }])
  root = mount()
  expect(labels(root)).toEqual([])
  await pick(root, new File(['{"type": "service_account"}'], 'key.json'))
  button(root, 'Resume import').click()
  await settle()
  expect(state.resume).toHaveBeenLastCalledWith({
    name: 'imp1',
    password: '{"type": "service_account"}',
  })
  app.unmount()

  state.listing = listing([{ ...failed, authentication: 'OAuth', can_resume: false }])
  root = mount()
  expect(status(root)).toBe(
    'Couldn’t sign in as leo@gmail.com. Start a new import and sign in again.',
  )
  expect(buttons(root)).toEqual(['Start import'])
  app.unmount()

  const kept = { ...failed, authentication: 'OAuth', failure: 'Unreachable', retries_left: 0 }
  state.listing = listing([kept])
  root = mount()
  expect(labels(root)).toEqual([])
  expect(button(root, 'Resume import').disabled).toBe(false)
})

it('takes an uploaded archive in place of a sign-in', async () => {
  const root = mount()

  await type(root, 'What to import', 'Takeout')
  expect(labels(root)).toEqual(['What to import'])
  expect(button(root, 'Start import').disabled).toBe(true)

  const picker = await pick(root, new File(['zip'], 'takeout.zip'))
  expect(picker.accept).toBe('.zip,.tgz,.tar.gz')
  expect(
    state.uploaded.map(({ reference, input }) => [reference, input.offset ?? input.filename]),
  ).toEqual([
    ['create', 'takeout.zip'],
    ['chunk', 0],
  ])
  expect(state.uploaded[0].input.size).toBe(3)

  button(root, 'Start import').click()
  await settle()
  expect(state.start).toHaveBeenCalledWith({
    account: 'personal',
    source: 'Takeout',
    upload_id: 'u1',
  })
  expect(shownFile(root)).toBe('No file chosen')
  expect(button(root, 'Start import').disabled).toBe(true)
})

it('forgets an uploaded archive once the person picks something else to import', async () => {
  const root = mount()

  await type(root, 'What to import', 'Maildir')
  await pick(root, new File(['zip'], 'maildir.zip'))
  expect(shownFile(root)).toBe('maildir.zip')
  expect(button(root, 'Start import').disabled).toBe(false)

  await type(root, 'What to import', 'IMAP')
  await type(root, 'What to import', 'Maildir')
  expect(shownFile(root)).toBe('No file chosen')
  expect(button(root, 'Start import').disabled).toBe(true)

  await pick(root, new File(['zip'], 'maildir.zip'))
  await type(root, 'What to import', 'Takeout')
  expect(shownFile(root)).toBe('No file chosen')
  expect(button(root, 'Start import').disabled).toBe(true)
})

it('stops sending an archive once its upload is cancelled', async () => {
  const root = mount()
  await type(root, 'What to import', 'Takeout')
  let release = () => {}
  state.held = new Promise((resolve) => (release = resolve))

  await pick(root, new File([new Uint8Array(9 * 1024 * 1024)], 'takeout.zip'))
  const chunks = () => state.uploaded.filter(({ reference }) => reference === 'chunk')
  expect(chunks()).toHaveLength(1)
  button(root, 'Cancel upload').click()
  release()
  await settle()

  expect(chunks()).toHaveLength(1)
  expect(chunks()[0].signal?.aborted).toBe(true)
  expect(button(root, 'Start import').disabled).toBe(true)
  expect(alert(root)).toBeUndefined()
})

it('forgets the archive uploaded before once another upload starts, even if that one is cancelled', async () => {
  const root = mount()
  await type(root, 'What to import', 'Takeout')
  await pick(root, new File(['zip'], 'first.zip'))
  expect(button(root, 'Start import').disabled).toBe(false)

  let release = () => {}
  state.held = new Promise((resolve) => (release = resolve))
  await pick(root, new File(['zip'], 'second.zip'))
  button(root, 'Cancel upload').click()
  release()
  await settle()

  expect(shownFile(root)).toBe('No file chosen')
  expect(button(root, 'Start import').disabled).toBe(true)
})

it('offers a new import after one that ended, and resuming one that can carry on', () => {
  const results = [{ type: 'Emails', copied: 1204, skipped: 3, failed: 2 }]
  const takeout = {
    ...failed,
    source: 'Takeout',
    is_upload: true,
    provider: 'Other',
    email_address: '',
    results,
  }
  state.listing = listing([{ ...takeout, status: 'Completed', failure: '', can_resume: false }])
  const completed = mount()
  expect(status(completed)).toBeUndefined()
  expect(labels(completed)).toContain('What to import')
  app.unmount()

  state.listing = listing([
    { ...takeout, failure: 'Incomplete', retries_left: 0, can_resume: false },
  ])
  const incomplete = mount()
  expect(status(incomplete)).toContain('2 messages')
  expect(labels(incomplete)).toEqual([
    'What to import',
    'Import from',
    'Email address',
    'App password',
  ])
  expect(button(incomplete, 'Start import')).toBeTruthy()
  app.unmount()

  state.listing = listing([
    {
      ...failed,
      failure: 'Address Refused',
      provider: 'Other',
      retries_left: 0,
      can_resume: false,
    },
  ])
  const refused = mount()
  expect(status(refused)).toContain('Start a new import with a different server address')
  expect(buttons(refused)).toEqual(['Start import'])
  app.unmount()

  state.listing = listing([{ ...takeout, failure: 'Timed Out', retries_left: 2 }])
  const waiting = mount()
  expect(labels(waiting)).toEqual([])
  expect(button(waiting, 'Resume import').disabled).toBe(false)
})

it('shows how far a running import is, and the time left once there is one, in place of the form', async () => {
  state.listing = listing([
    {
      ...running,
      stage: 'Reading',
      progress: 12,
      messages_found: 5000,
      messages_read: 1204,
      seconds_left: null,
    },
  ])
  const reading = mount()

  const step = 'Step 1 of 2: reading your mail from Gmail.'
  expect(status(reading)).toBe(step)
  expect(reading.textContent?.split(step)).toHaveLength(2)
  expect(reading.textContent).toContain('1,204 of 5,000')
  const bar = reading.querySelector('[role="progressbar"]')
  expect(bar?.getAttribute('aria-label')).toBe(step)
  expect(bar?.getAttribute('aria-valuenow')).toBe('12')
  expect(labels(reading)).toEqual([])
  expect(buttons(reading)).toEqual(['Cancel import'])
  state.confirm.mockResolvedValueOnce(false)
  button(reading, 'Cancel import').click()
  await settle()
  expect(state.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Cancel this import?', destructive: true }),
  )
  expect(state.cancel).not.toHaveBeenCalled()

  state.confirm.mockResolvedValueOnce(true)
  button(reading, 'Cancel import').click()
  await settle()
  expect(state.cancel).toHaveBeenCalledWith({ name: 'imp1' })
  app.unmount()

  state.listing = listing([
    {
      ...running,
      stage: 'Copying',
      progress: 80,
      messages_found: 5000,
      messages_read: 5000,
      messages_written: 3000,
      seconds_left: 700,
    },
  ])
  const copying = mount()

  const copyingStep = 'Step 2 of 2: copying your mail into leo@example.com.'
  expect(status(copying)).toBe(copyingStep)
  expect(copying.textContent).toContain('3,000 of 5,000')
  const copyingBar = copying.querySelector('[role="progressbar"]')
  expect(copyingBar?.getAttribute('aria-label')).toBe(copyingStep)
  expect(copyingBar?.getAttribute('aria-valuenow')).toBe('80')
})

it('names the account it copies into, and lets a person with several choose', async () => {
  const single = mount()
  expect(single.textContent).toContain('Everything is copied into leo@example.com.')
  expect(labels(single)).not.toContain('Import into')
  app.unmount()

  state.accounts = [
    { id: 'personal', _name: 'leo@example.com' },
    { id: 'team', _name: 'sales@example.com' },
  ]
  const root = mount()
  expect(state.options['Import into']).toEqual([
    { label: 'leo@example.com', value: 'personal' },
    { label: 'sales@example.com', value: 'team' },
  ])
  expect(state.query?.input).toEqual({ account: 'personal' })

  state.refetch.mockImplementation(async () => {
    if (state.query)
      state.query.data = listing([
        { ...failed, account: 'team', email_address: 'sales@gmail.com', retries_left: 0 },
      ])
  })
  expect(status(root)).toBeUndefined()
  await type(root, 'Import into', 'team')
  expect(state.query?.input).toEqual({ account: 'team' })
  expect(status(root)).toContain('sales@gmail.com')
  button(root, 'Start a new import').click()
  await settle()
  await type(root, 'Email address', 'leo@gmail.com')
  await type(root, 'App password', 'app password')
  button(root, 'Start import').click()
  await settle()
  expect(state.start).toHaveBeenCalledWith(expect.objectContaining({ account: 'team' }))
})

it('keeps the form and a running upload while the imports of another account load', async () => {
  state.accounts = [
    { id: 'personal', _name: 'leo@example.com' },
    { id: 'team', _name: 'sales@example.com' },
  ]
  const root = mount()
  await type(root, 'What to import', 'Takeout')
  let release = () => {}
  state.held = new Promise((resolve) => (release = resolve))
  await pick(root, new File(['zip'], 'takeout.zip'))

  await type(root, 'Import into', 'team')
  if (state.query) state.query.data = undefined
  await settle()
  expect(labels(root)).toEqual(['Import into', 'What to import'])
  expect(state.uploaded.at(-1)?.signal?.aborted).toBe(false)
  release()
  await settle()
  expect(button(root, 'Start import').disabled).toBe(true)

  if (state.query) state.query.data = listing()
  await settle()
  button(root, 'Start import').click()
  await settle()
  expect(state.start).toHaveBeenCalledWith({ account: 'team', source: 'Takeout', upload_id: 'u1' })
})

it('keeps an upload, running or done, while another account’s import is resumed', async () => {
  state.accounts = [
    { id: 'personal', _name: 'leo@example.com' },
    { id: 'team', _name: 'sales@example.com' },
  ]
  const root = mount()
  await type(root, 'What to import', 'Takeout')
  let release = () => {}
  state.held = new Promise((resolve) => (release = resolve))
  await pick(root, new File(['zip'], 'takeout.zip'))

  await type(root, 'Import into', 'team')
  if (state.query)
    state.query.data = listing([
      { ...failed, account: 'team', failure: 'Timed Out', retries_left: 2 },
    ])
  await settle()
  expect(buttons(root)).toContain('Resume import')
  expect(labels(root)).toEqual(['Import into', 'App password'])
  release()
  await settle()
  expect(state.uploaded.at(-1)?.signal?.aborted).toBe(false)

  button(root, 'Start a new import').click()
  await settle()
  expect(shownFile(root)).toBe('takeout.zip')
  button(root, 'Start import').click()
  await settle()
  expect(state.start).toHaveBeenCalledWith({ account: 'team', source: 'Takeout', upload_id: 'u1' })
})

it('lists the imports of the first account when no account is chosen yet', () => {
  state.accountId = ''
  state.accounts = [{ id: 'team', _name: 'sales@example.com' }]
  mount()
  expect(state.query?.input).toEqual({ account: 'team' })
})

it('waits for the imports before offering a form, and offers to try again when they fail', async () => {
  state.listing = undefined
  const loading = mount()
  expect(loading.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('Loading')
  expect(labels(loading)).toEqual([])
  expect(buttons(loading)).toEqual([])
  app.unmount()

  state.error = new Error('offline')
  const failing = mount()
  expect(failing.querySelector('[role="alert"]')?.textContent).toContain(
    'Could not load your imports',
  )
  expect(labels(failing)).toEqual([])
  button(failing, 'Retry').click()
  await settle()
  expect(state.refetch).toHaveBeenCalled()
})

it('resumes a refused sign-in only once the app password is entered again', async () => {
  state.listing = listing([failed])
  const root = mount()
  expect(button(root, 'Resume import').disabled).toBe(true)

  await type(root, 'App password', 'new app password')
  button(root, 'Resume import').click()
  await settle()

  expect(state.resume).toHaveBeenCalledWith({ name: 'imp1', password: 'new app password' })
})

it('offers a new import in place of one that cannot get further', async () => {
  state.listing = listing([{ ...failed, provider: 'Other', email_address: 'leo', retries_left: 0 }])
  const root = mount()
  expect(status(root)).toContain('leo')
  expect(labels(root)).toEqual(['App password'])

  button(root, 'Start a new import').click()
  await settle()
  expect(status(root)).toBeUndefined()
  expect(labels(root)).toEqual(['What to import', 'Import from', 'Email address', 'App password'])
  await type(root, 'Email address', 'leo@gmail.com')
  await type(root, 'App password', 'app password')
  button(root, 'Start import').click()
  await settle()
  expect(state.start).toHaveBeenCalledWith(
    expect.objectContaining({ source: 'IMAP', email_address: 'leo@gmail.com' }),
  )
  expect(state.resume).not.toHaveBeenCalled()
})

it('never carries an app password over to another import', async () => {
  state.listing = listing([failed])
  const root = mount()
  const password = () =>
    requireTestElement(root.querySelector('[aria-label="App password"]'), HTMLInputElement).value

  await type(root, 'App password', 'gmail app password')
  button(root, 'Start a new import').click()
  await settle()
  expect(password()).toBe('')
  app.unmount()

  state.listing = listing()
  const fresh = mount()
  await type(fresh, 'App password', 'new app password')
  if (state.query) state.query.data = listing([failed])
  await settle()
  expect(buttons(fresh)).toContain('Resume import')
  expect(
    requireTestElement(fresh.querySelector('[aria-label="App password"]'), HTMLInputElement).value,
  ).toBe('')
})

it('shows why an import stopped again after the person chose to start a new one', async () => {
  const timedOut = { ...failed, failure: 'Timed Out', retries_left: 2 }
  state.listing = listing([timedOut])
  const root = mount()
  button(root, 'Start a new import').click()
  await settle()
  expect(status(root)).toBeUndefined()

  if (state.query) state.query.data = listing([{ ...timedOut, status: 'Queued' }])
  await settle()
  if (state.query) state.query.data = listing([timedOut])
  await settle()
  expect(status(root)).toBe('The import ran out of time. Suite will carry on in a few minutes.')
  expect(buttons(root)).toContain('Resume import')
})

it('drops a refused resume once the person starts a new import instead', async () => {
  state.listing = listing([{ ...failed, failure: 'Timed Out', retries_left: 2 }])
  const root = mount()
  state.resume.mockRejectedValue(new Error('This account already has an import under way.'))
  button(root, 'Resume import').click()
  await settle()
  expect(handled.splice(0)).toHaveLength(1)
  expect(alert(root)).toBe('This account already has an import under way.')

  button(root, 'Start a new import').click()
  await settle()
  expect(alert(root)).toBeUndefined()
})

it('says why the server turned a start down', async () => {
  const root = mount()
  await type(root, 'Email address', 'leo@gmail.com')
  await type(root, 'App password', 'app password')
  const refusal = new Error('This account already has an import under way.')
  state.start.mockRejectedValue(refusal)
  button(root, 'Start import').click()
  await settle()

  expect(alert(root)).toBe('This account already has an import under way.')
  expect(handled.splice(0)).toEqual([refusal])
})

it('shows a cancel the server turned down, until the import is no longer running', async () => {
  state.listing = listing([{ ...running, stage: 'Reading', progress: 12 }])
  const root = mount()
  state.confirm.mockResolvedValue(true)
  const refusal = new Error('This import has already ended.')
  state.cancel.mockRejectedValue(refusal)
  button(root, 'Cancel import').click()
  await settle()
  expect(alert(root)).toBe('This import has already ended.')
  expect(handled.splice(0)).toEqual([refusal])

  if (state.query) state.query.data = listing([{ ...running, status: 'Completed' }])
  await settle()
  expect(alert(root)).toBeUndefined()
  expect(labels(root)).toContain('What to import')
})

it('says what comes next for an import that ended early, and never offers to remove it', () => {
  state.listing = listing([{ ...failed, failure: 'Timed Out', retries_left: 2 }])
  const retrying = mount()
  expect(status(retrying)).toBeTruthy()
  expect(buttons(retrying)).toEqual(['Start a new import', 'Resume import'])
  expect(button(retrying, 'Resume import').disabled).toBe(false)
  app.unmount()

  state.listing = listing([{ ...failed, failure: 'Timed Out', retries_left: 0 }])
  const spent = mount()
  expect(status(spent)).not.toBe(status(retrying))
  expect(button(spent, 'Resume import').disabled).toBe(true)
  app.unmount()

  state.listing = listing([
    { ...failed, status: 'Cancelled', failure: '', retries_left: 0, can_resume: false },
  ])
  const cancelled = mount()
  expect(status(cancelled)).toBeUndefined()
  expect(buttons(cancelled)).toEqual(['Start import'])
})

it('offers nothing to start on a site that cannot import', () => {
  state.listing = { is_available: false, sources: SOURCES, rows: [] }
  const root = mount()

  expect(root.querySelector('button')).toBeNull()
  expect(root.querySelector('input')).toBeNull()
})
