import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { requireTestElement } from '@/platform/testing/dom'
import { translate } from '@/platform/translation'

import ImportsExportsView from './ImportsExportsView.vue'

type Asked = Record<string, unknown>

interface Server {
  imports: Asked[]
  exports: Asked[]
  askedImports: Asked[]
  askedExports: Asked[]
  total: number | undefined
  hasAccounts: boolean
}

const server = vi.hoisted(() => {
  const state: Server = {
    imports: [],
    exports: [],
    askedImports: [],
    askedExports: [],
    total: undefined,
    hasAccounts: true,
  }
  return state
})
vi.hoisted(() => {
  const account = (id: string, address: string, is_personal: boolean) => ({
    account: id,
    id,
    _name: address,
    is_personal,
    in_mail: true,
    in_calendar: true,
    jmap_account: id,
    default_outgoing_email: address,
    enable_screening: false,
    block_remote_images: false,
    on_block_old_mail: 'Keep',
  })
  const signedIn = {
    name: 'leo@example.com',
    email: 'leo@example.com',
    full_name: 'Leo',
    first_name: 'Leo',
    last_name: null,
    enabled: 1,
    user_image: null,
    user_type: 'System User',
    username: null,
    api_key: null,
    time_zone: 'UTC',
    system_time_zone: 'UTC',
    group_by_date: 0,
    show_reading_pane: 0,
    undo_send_period: '10',
    user_settings: '{}',
    is_suite_admin: false,
    is_system_manager: false,
    is_jmap_configured: true,
    max_attachment_size: 25_000_000,
    inbox_tabs: [],
    split_inbox: 0,
    all_mail_tab: 1,
    notify_categories: [],
    notify_unknown_senders: 0,
    email_classification: false,
    has_mail_directory: false,
    accounts: [
      account('personal', 'leo@example.com', true),
      account('team', 'sales@example.com', false),
    ],
  }
  const answer = (body: unknown) =>
    Promise.resolve(
      new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }),
    )
  globalThis.fetch = async (input, init) => {
    const request =
      input instanceof Request ? input : new Request(new URL(String(input), 'http://x'), init)
    const url = new URL(request.url)
    if (url.pathname.endsWith('/mail/account-imports/history')) {
      server.askedImports.push(Object.fromEntries(url.searchParams))
      return answer({
        data: { items: server.imports, total: server.total ?? server.imports.length },
      })
    }
    if (url.pathname.endsWith('get_user_info'))
      return answer({
        message: { ...signedIn, accounts: server.hasAccounts ? signedIn.accounts : [] },
      })
    if (url.pathname.endsWith('/mail/account-exports/history')) {
      server.askedExports.push(Object.fromEntries(url.searchParams))
      return answer({
        data: { items: server.exports, total: server.total ?? server.exports.length },
      })
    }
    return answer({ message: {} })
  }
})

const identity = vi.hoisted(() => ({ signIns: 0, signInAgain: () => {} }))
vi.mock('@/platform/session', async (original) => {
  const { ref } = await import('vue')
  const session = {
    status: ref('authenticated'),
    user: ref({ id: 'leo@example.com', fullName: 'Leo', avatar: null }),
    capabilities: ref({}),
    onLogout: () => () => {},
    refresh: async () => {},
  }
  identity.signInAgain = () => {
    session.user.value = { ...session.user.value, id: `leo+${++identity.signIns}@example.com` }
  }
  return { ...(await original<object>()), useSession: () => session }
})

const slot = vi.hoisted(() => ({ template: '<div><slot /></div>' }))
vi.mock('frappe-ui', () => ({
  Badge: defineComponent({ props: ['label'], template: '<b>{{ label }}</b>' }),
  Breadcrumbs: defineComponent({
    props: ['items'],
    template: '<nav><span v-for="item in items" :key="item.label">{{ item.label }}</span></nav>',
  }),
  Button: defineComponent({ props: ['label'], template: '<button>{{ label }}</button>' }),
  ErrorMessage: slot,
  FormControl: defineComponent({
    props: ['modelValue', 'options'],
    emits: ['update:modelValue'],
    template: `<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)">
      <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>`,
  }),
  Skeleton: defineComponent({ template: '<i />' }),
  Tabs: defineComponent({
    props: ['tabs', 'modelValue'],
    emits: ['update:modelValue'],
    template: `<div>
      <button v-for="tab in tabs" :key="tab.value" role="tab" :aria-selected="tab.value === modelValue"
        @click="$emit('update:modelValue', tab.value)">{{ tab.label }}</button>
      <slot name="tab-panel" />
    </div>`,
  }),
  toast: {},
}))

const imported = (name: string, fields: Asked) => ({
  name,
  account: 'personal',
  source: 'IMAP',
  provider: 'Gmail',
  authentication: 'Password',
  email_address: 'leo@gmail.com',
  status: 'Completed',
  stage: '',
  failure: '',
  results: [],
  progress: 0,
  messages_found: 0,
  messages_read: 0,
  messages_written: 0,
  seconds_left: null,
  retries_left: 0,
  can_resume: false,
  is_upload: false,
  creation: '2026-03-04 10:00:00',
  completed_at: null,
  ...fields,
})
const exported = (name: string, fields: Asked = {}) => ({
  name,
  account: 'personal',
  status: 'Completed',
  stage: '',
  failure: '',
  contents: ['Mail', 'Calendars', 'Contacts', 'Filters'],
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
  completed_at: '2026-03-04 10:05:00',
  expires_at: '2026-03-11 10:05:00',
  ...fields,
})

const listeners = new Map<string, () => void>()
const socket = {
  on: (event: string, listener: () => void) => void listeners.set(event, listener),
  off: (event: string) => void listeners.delete(event),
}

const apps: ReturnType<typeof createApp>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  identity.signInAgain()
  document.body.innerHTML = ''
  Object.assign(server, {
    imports: [],
    exports: [],
    askedImports: [],
    askedExports: [],
    total: undefined,
    hasAccounts: true,
  })
})

async function open(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/imports-exports', name: 'mail-imports-exports', component: ImportsExportsView },
    ],
  })
  await router.push(path)
  const element = document.createElement('div')
  document.body.append(element)
  const app = createApp({ render: () => h(RouterView) })
  app.config.globalProperties.__ = translate
  app.provide('$socket', socket)
  app.use(createPinia())
  app.use(router)
  apps.push(app)
  app.mount(element)
  return { element, router }
}

const selectedTab = (element: HTMLElement) =>
  element.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim()
const rowsOf = (element: HTMLElement) =>
  Array.from(element.querySelectorAll('[role="row"]'))
    .slice(1)
    .map((row) =>
      Array.from(row.querySelectorAll('[role="cell"], [role="gridcell"]'), (cell) =>
        cell.textContent?.trim(),
      ),
    )

function choose(element: HTMLElement, label: string, value: string) {
  const select = requireTestElement(
    element.querySelector(`select[aria-label="${label}"]`),
    HTMLSelectElement,
  )
  select.value = value
  select.dispatchEvent(new Event('change'))
}

function press(element: HTMLElement, label: string) {
  const found = Array.from(element.querySelectorAll('button')).find(
    (button) => button.textContent?.trim() === label,
  )
  requireTestElement(found, HTMLButtonElement).click()
}

it('lists the imports when no account is selected', async () => {
  server.hasAccounts = false
  server.imports = [imported('done', { account: 'gone' })]
  const { element } = await open('/imports-exports')

  await vi.waitFor(() =>
    expect(rowsOf(element).map((cells) => cells.slice(1))).toEqual([
      ['Completed', 'Mail', 'Gmail', 'gone', 'Nothing new'],
    ]),
  )
})

it('opens on imports and says what each brought, from where and how far it is', async () => {
  server.imports = [
    imported('running', {
      status: 'In Progress',
      stage: 'Copying',
      progress: 70,
      messages_found: 5000,
      messages_written: 1204,
    }),
    imported('reading', {
      status: 'In Progress',
      stage: 'Reading',
      progress: 45,
      source: 'Takeout',
      is_upload: true,
    }),
    imported('done', {
      source: 'CalDAV',
      provider: 'Other',
      email_address: 'leo@dav.example.com',
      results: [
        { type: 'Calendars', copied: 1, skipped: 0, failed: 0 },
        { type: 'Calendar events', copied: 12, skipped: 3, failed: 0 },
      ],
    }),
    imported('waiting', { status: 'Queued', provider: 'Yahoo', account: 'team' }),
  ]
  const { element } = await open('/imports-exports')

  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(4))
  expect(selectedTab(element)).toBe('Import')
  await vi.waitFor(() =>
    expect(rowsOf(element).map((cells) => cells.slice(1))).toEqual([
      ['In progress', 'Mail', 'Gmail', 'leo@example.com', '1,204 of 5,000 messages copied'],
      [
        'In progress',
        'A Google Takeout or Suite export',
        'Uploaded file',
        'leo@example.com',
        '45%',
      ],
      ['Completed', 'Calendars', 'leo@dav.example.com', 'leo@example.com', '12 events copied'],
      ['Queued', 'Mail', 'Yahoo', 'sales@example.com', 'Waiting to start'],
    ]),
  )
  expect(element.querySelector('[role="row"] a, a[role="row"]')).toBeNull()
  expect(server.askedImports).toEqual([{ start: '0', page_length: '100' }])
  expect(server.askedExports).toEqual([])
})

it('says why an import ended early, with what it brought, and follows a running one as it goes', async () => {
  server.imports = [
    imported('refused', { status: 'Failed', failure: 'Provider Refused' }),
    imported('unreachable', {
      status: 'Failed',
      failure: 'Unreachable',
      provider: 'Other',
      email_address: 'leo@mail.example.com',
    }),
    imported('private', {
      status: 'Failed',
      failure: 'Address Refused',
      provider: 'Other',
      email_address: 'leo@mail.example.com',
    }),
    imported('file', {
      status: 'Failed',
      failure: 'File Refused',
      source: 'Maildir',
      is_upload: true,
    }),
    imported('slow', { status: 'Failed', failure: 'Timed Out' }),
    imported('full', { status: 'Failed', failure: 'No Room', source: 'Takeout', is_upload: true }),
    imported('partly', {
      status: 'Failed',
      failure: 'Incomplete',
      results: [{ type: 'Emails', copied: 1204, skipped: 0, failed: 3 }],
    }),
    imported('broken', { status: 'Failed', failure: 'Unexpected' }),
    imported('cancelled', { status: 'Cancelled' }),
    imported('running', { status: 'In Progress', stage: 'Reading', progress: 10 }),
  ]
  const { element } = await open('/imports-exports')

  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(10))
  expect(rowsOf(element).map((cells) => cells.at(-1))).toEqual([
    'Couldn’t sign in',
    'Couldn’t reach the server',
    'Suite can’t reach that server address',
    'That file can’t be imported',
    'The import ran out of time',
    'Suite doesn’t have space to unpack this archive',
    '1,204 messages copied. 3 messages couldn’t be copied.',
    'The import stopped',
    'Cancelled before anything was copied',
    '10%',
  ])
  expect(
    element.querySelector('[title="1,204 messages copied. 3 messages couldn’t be copied."]'),
  ).not.toBeNull()

  server.imports = [imported('running', { status: 'In Progress', stage: 'Reading', progress: 40 })]
  listeners.get('account_import_updated')?.()
  await vi.waitFor(() =>
    expect(rowsOf(element)).toEqual([
      [expect.any(String), 'In progress', 'Mail', 'Gmail', 'leo@example.com', '40%'],
    ]),
  )
})

it('asks for only the imports the status and what filters name', async () => {
  const { element } = await open('/imports-exports?tab=import')
  await vi.waitFor(() => expect(server.askedImports).toHaveLength(1))

  choose(element, 'Status', 'Failed')
  await vi.waitFor(() => expect(server.askedImports.at(-1)).toMatchObject({ status: 'Failed' }))
  expect(server.askedImports.at(-1)).not.toHaveProperty('source')

  choose(element, 'What was imported', 'CardDAV')
  await vi.waitFor(() =>
    expect(server.askedImports.at(-1)).toEqual({
      status: 'Failed',
      source: 'CardDAV',
      start: '0',
      page_length: '100',
    }),
  )
})

it('lists each export with what it holds, how it ended and a download link while it lasts', async () => {
  server.exports = [
    exported('AEX-3', {
      status: 'In Progress',
      stage: 'Reading',
      progress: 20,
      account: 'team',
      contents: ['Calendars'],
    }),
    exported('AEX-2', {
      contents: ['Mail', 'Filters'],
      messages: 1204,
      filters: 1,
      size: 2048,
      is_downloadable: true,
    }),
    exported('AEX-1', { status: 'Failed', failure: 'No Room', contents: ['Contacts'] }),
  ]
  const { element } = await open('/imports-exports?tab=export')

  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(3))
  expect(selectedTab(element)).toBe('Export')
  expect(server.askedExports).toEqual([{ start: '0', page_length: '100' }])
  expect(server.askedImports).toEqual([])
  expect(rowsOf(element).map((cells) => cells.slice(1))).toEqual([
    ['In progress', 'sales@example.com', 'Calendars', '20%', '—', '—'],
    [
      'Completed',
      'leo@example.com',
      'Mail and Filters',
      '1,204 messages and 1 filter',
      '2 KB. Available until Mar 11, 2026',
      'Download',
    ],
    [
      'Failed',
      'leo@example.com',
      'Contacts',
      'Suite doesn’t have space to finish this export',
      '—',
      '—',
    ],
  ])
  const links = Array.from(element.querySelectorAll('a[download]'), (link) =>
    link.getAttribute('href'),
  )
  expect(links).toEqual(['/api/suite/mail/account-exports/AEX-2/download'])

  server.exports = [exported('AEX-3', { status: 'Cancelled', account: 'team' })]
  listeners.get('account_export_updated')?.()
  await vi.waitFor(() =>
    expect(rowsOf(element)[0]?.slice(1, 3)).toEqual(['Cancelled', 'sales@example.com']),
  )
})

it('asks for only the exports the status filter names', async () => {
  const { element } = await open('/imports-exports?tab=export')
  await vi.waitFor(() => expect(server.askedExports).toHaveLength(1))

  choose(element, 'Status', 'In Progress')
  await vi.waitFor(() =>
    expect(server.askedExports.at(-1)).toEqual({
      status: 'In Progress',
      start: '0',
      page_length: '100',
    }),
  )
})

it('keeps the tab in the address as the person switches', async () => {
  const { element, router } = await open('/imports-exports')
  await vi.waitFor(() => expect(server.askedImports).toHaveLength(1))

  press(element, 'Export')
  await vi.waitFor(() => expect(server.askedExports).toHaveLength(1))
  expect(router.currentRoute.value.query).toEqual({ tab: 'export' })
  expect(selectedTab(element)).toBe('Export')
})

it('follows a running import by asking for the first page alone, keeping the pages after it', async () => {
  server.imports = [imported('running', { status: 'In Progress', stage: 'Reading', progress: 10 })]
  server.total = 2
  const { element } = await open('/imports-exports')
  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(1))
  server.imports = [imported('older', { creation: '2026-03-01 10:00:00' })]
  press(element, 'Load more')
  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(2))
  server.askedImports = []

  server.imports = [imported('running', { status: 'In Progress', stage: 'Reading', progress: 40 })]
  listeners.get('account_import_updated')?.()

  await vi.waitFor(() =>
    expect(rowsOf(element).map((cells) => cells.at(-1))).toEqual(['40%', 'Nothing new']),
  )
  expect(server.askedImports).toEqual([{ start: '0', page_length: '100' }])
})

it('loads the next page from where the last one ended', async () => {
  server.exports = [exported('AEX-2')]
  server.total = 2
  const { element } = await open('/imports-exports?tab=export')
  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(1))

  server.exports = [exported('AEX-1', { creation: '2026-03-01 10:00:00' })]
  press(element, 'Load more')

  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(2))
  expect(server.askedExports.at(-1)).toMatchObject({ start: '1' })
  expect(
    Array.from(element.querySelectorAll('button'), (button) => button.textContent),
  ).not.toContain('Load more')
})
