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
}

const server = vi.hoisted(() => {
  const state: Server = {
    imports: [],
    exports: [],
    askedImports: [],
    askedExports: [],
    total: undefined,
  }
  return state
})
vi.hoisted(() => {
  const answer = (body: unknown) =>
    Promise.resolve(
      new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }),
    )
  globalThis.fetch = async (input, init) => {
    const request =
      input instanceof Request ? input : new Request(new URL(String(input), 'http://x'), init)
    const url = new URL(request.url)
    if (url.pathname.endsWith('get_provider_import_history')) {
      server.askedImports.push(await request.json())
      return answer({
        message: { items: server.imports, total: server.total ?? server.imports.length },
      })
    }
    if (url.pathname.endsWith('/mail/exchanges')) {
      server.askedExports.push(Object.fromEntries(url.searchParams))
      return answer({
        data: { items: server.exports, total: server.total ?? server.exports.length },
      })
    }
    return answer({ message: {} })
  }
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
  email_address: 'leo@gmail.com',
  status: 'Completed',
  stage: '',
  failure: '',
  folders_created: 0,
  messages_copied: 0,
  messages_skipped: 0,
  messages_failed: 0,
  results: [],
  progress: 0,
  messages_found: 0,
  messages_read: 0,
  messages_written: 0,
  seconds_left: null,
  retries_left: 0,
  can_resume: false,
  creation: '2026-03-04 10:00:00',
  completed_at: null,
  ...fields,
})
const exported = (doctype: string, name: string, fields: Asked = {}) => ({
  doctype,
  name,
  status: 'Completed',
  operation: 'Export',
  started_at: '2026-03-04 10:00:00',
  completed_at: null,
  output: null,
  import_format: null,
  export_format: 'mbox',
  export_archive_type: '.zip',
  ...fields,
})

const apps: ReturnType<typeof createApp>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
  Object.assign(server, {
    imports: [],
    exports: [],
    askedImports: [],
    askedExports: [],
    total: undefined,
  })
})

async function open(path: string) {
  const Stub = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/imports-exports', name: 'mail-imports-exports', component: ImportsExportsView },
      { path: '/mail-exchanges/:id', name: 'mail-exchange', component: Stub },
      { path: '/contacts-exchanges/:id', name: 'mail-contacts-exchange', component: Stub },
      { path: '/calendar-exchanges/:id', name: 'mail-calendar-exchange', component: Stub },
    ],
  })
  await router.push(path)
  const element = document.createElement('div')
  document.body.append(element)
  const app = createApp({ render: () => h(RouterView) })
  app.config.globalProperties.__ = translate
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
    }),
    imported('done', {
      source: 'CalDAV',
      provider: 'Other',
      email_address: 'leo@dav.example.com',
      results: [{ type: 'Calendar events', copied: 12, skipped: 3, failed: 0 }],
    }),
    imported('waiting', { status: 'Queued', provider: 'Yahoo' }),
  ]
  const { element } = await open('/imports-exports')

  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(4))
  expect(selectedTab(element)).toBe('Import')
  expect(rowsOf(element).map((cells) => cells.slice(1))).toEqual([
    ['In progress', 'Mail', 'Gmail', '1,204 of 5,000 messages'],
    ['In progress', 'A Google Takeout archive', 'Uploaded file', '45%'],
    ['Completed', 'Calendars', 'leo@dav.example.com', '12 events copied'],
    ['Queued', 'Mail', 'Yahoo', 'Waiting to start'],
  ])
  expect(element.querySelector('[role="row"] a, a[role="row"]')).toBeNull()
  expect(server.askedImports).toEqual([{ start: 0, page_length: 100 }])
  expect(server.askedExports).toEqual([])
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
      start: 0,
      page_length: 100,
    }),
  )
})

it('opens on the exports of the kind the link asks for, each row leading to its own page', async () => {
  server.exports = [
    exported('Contacts Exchange', 'CEX-1', { export_format: 'vcf', status: 'Failed' }),
  ]
  const { element } = await open('/imports-exports?tab=export&kind=contacts')

  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(1))
  expect(selectedTab(element)).toBe('Export')
  expect(server.askedExports).toEqual([
    { doctype: 'Contacts Exchange', operation: 'Export', start: '0', page_length: '100' },
  ])
  expect(server.askedImports).toEqual([])
  expect(rowsOf(element)[0].slice(1)).toEqual(['Failed', 'Contacts', 'vcf', '.zip'])
  expect(element.querySelector('a[href="/contacts-exchanges/CEX-1"]')).not.toBeNull()
})

it('lists every kind of export together and narrows by status and kind', async () => {
  server.exports = [
    exported('Mail Exchange', 'MEX-1'),
    exported('Calendar Exchange', 'CAL-1', { export_format: 'ics' }),
  ]
  const { element, router } = await open('/imports-exports?tab=export')

  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(2))
  expect(server.askedExports).toEqual([{ operation: 'Export', start: '0', page_length: '100' }])
  expect(rowsOf(element).map((cells) => cells[2])).toEqual(['Mail', 'Calendar'])
  expect(element.querySelector('a[href="/mail-exchanges/MEX-1"]')).not.toBeNull()
  expect(element.querySelector('a[href="/calendar-exchanges/CAL-1"]')).not.toBeNull()

  choose(element, 'Status', 'In Progress')
  await vi.waitFor(() =>
    expect(server.askedExports.at(-1)).toEqual({
      operation: 'Export',
      status: 'In Progress',
      start: '0',
      page_length: '100',
    }),
  )

  choose(element, 'Kind', 'calendar')
  await vi.waitFor(() =>
    expect(server.askedExports.at(-1)).toMatchObject({
      doctype: 'Calendar Exchange',
      status: 'In Progress',
    }),
  )
  expect(router.currentRoute.value.query).toEqual({ tab: 'export', kind: 'calendar' })
})

it('keeps the tab in the address as the person switches', async () => {
  const { element, router } = await open('/imports-exports')
  await vi.waitFor(() => expect(server.askedImports).toHaveLength(1))

  press(element, 'Export')
  await vi.waitFor(() => expect(server.askedExports).toHaveLength(1))
  expect(router.currentRoute.value.query).toEqual({ tab: 'export' })
  expect(selectedTab(element)).toBe('Export')
})

it('loads the next page from where the last one ended', async () => {
  server.exports = [exported('Mail Exchange', 'MEX-1')]
  server.total = 2
  const { element } = await open('/imports-exports?tab=export')
  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(1))

  server.exports = [exported('Calendar Exchange', 'CAL-1')]
  press(element, 'Load more')

  await vi.waitFor(() => expect(rowsOf(element)).toHaveLength(2))
  expect(server.askedExports.at(-1)).toMatchObject({ start: '1' })
  expect(
    Array.from(element.querySelectorAll('button'), (button) => button.textContent),
  ).not.toContain('Load more')
})
