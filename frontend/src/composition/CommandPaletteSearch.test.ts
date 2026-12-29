import { createPinia, getActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, type App } from 'vue'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'

import type { api, OutputOf } from '@/api'
import { calendarArea } from '@/apps/calendar'
import { filesArea } from '@/apps/drive'
import { meetArea } from '@/apps/meet'
import { peopleArea } from '@/apps/people'
import { paletteSearchSources } from '@/composition/appRegistry'
import { PALETTE_SEARCH_KEY, type AreaDefinition } from '@/platform/contracts'
import { useSession } from '@/platform/session'
import SuiteCommandPalette from '@/shell/SuiteCommandPalette.vue'

type SuiteAccount = NonNullable<OutputOf<typeof api.suite.account.get>>
type MailUser = NonNullable<OutputOf<typeof api.mail.account.get>>
type FoundEvent = OutputOf<typeof api.calendar.events.search>[number]

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../node_modules/frappe-ui/src/components/Dialog')),
  ...(await import('../../../node_modules/frappe-ui/src/components/KeyboardShortcut')),
  ...(await import('../../../node_modules/frappe-ui/src/components/Tooltip')),
  ...(await import('../../../node_modules/frappe-ui/src/composables/useKeyboardShortcut')),
  toast: { success: () => {}, error: () => {}, warning: () => {}, info: () => {} },
}))

const net = vi.hoisted(() => {
  const personalRoot = 'personal-root'
  const searches: string[] = []
  const asked: string[] = []
  const failing = new Set<string>()
  const account = {
    account: 'acc',
    id: 'acc',
    _name: 'maya@example.com',
    is_personal: true,
    in_mail: true,
    in_calendar: true,
    jmap_account: 'acc',
    default_outgoing_email: 'maya@example.com',
    enable_screening: false,
    block_remote_images: false,
    on_block_old_mail: 'Keep',
  }
  const user = {
    name: 'maya@example.com',
    email: 'maya@example.com',
    full_name: 'Maya',
    first_name: 'Maya',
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
    accounts: [account],
  } satisfies MailUser
  const planReview = {
    name: 'evt-row',
    account: 'acc',
    id: 'evt-1',
    uid: 'evt-1@example.com',
    title: 'Plan review',
    start: '2026-12-10T10:00:00',
    duration: 'PT1H',
    time_zone: 'UTC',
    status: 'confirmed',
    description: '',
    show_without_time: 0,
    recurrence_id: null,
    recurrence_rule: null,
    organizer: 'maya@example.com',
    calendars: [],
    created: null,
    draft: 0,
    recurrence_id_time_zone: '',
    privacy: 'public',
    free_busy_status: 'busy',
    locations: [],
    alerts: [],
    use_default_alerts: 1,
    created_utc: '2026-12-01T00:00:00Z',
    updated_utc: '2026-12-01T00:00:00Z',
    origin: true,
    may_invite_self: 0,
    may_invite_others: 0,
    hide_attendees: 0,
    creation: '2026-12-01 00:00:00',
    modified: '2026-12-01 00:00:00',
    sequence: 0,
    keywords: [],
    links: [],
    participants: [],
  } satisfies FoundEvent
  const events: FoundEvent[] = []
  const session: SuiteAccount = {
    name: 'maya@example.com',
    email: 'maya@example.com',
    full_name: 'Maya',
    avatar: null,
    time_zone: null,
    roles: { system_manager: false, suite_admin: false, suite_guest: false },
    is_jmap_configured: true,
    is_mail_server_configured: true,
    is_mail_directory_configured: false,
    must_change_password: false,
    security_enrollment_required: false,
    security_enrollment_deadline: null,
    setup_required: false,
    needs_welcome: false,
    get_started_hidden: false,
    frappe_account: false,
    allow_multiple_accounts: false,
  }
  const contact = {
    id: 'contact-1',
    full_name: 'Planner Priya',
    kind: 'individual',
    emails: [{ address: 'priya@example.com' }],
  }
  const driveNode = (name: string, title: string, kind: string, contentDoctype: string | null) => ({
    name,
    title,
    kind,
    parent_node: personalRoot,
    root: personalRoot,
    state: 'Active',
    trash_root: null,
    trashed_at: null,
    size: 0,
    mime: null,
    url: null,
    content_doctype: contentDoctype,
    content_docname: contentDoctype ? `${name}-content` : null,
    is_template: 0,
    owner: {
      id: 'me@example.com',
      full_name: 'Me',
      user_image: null,
      email: null,
      is_guest: false,
    },
    creation: null,
    modified: null,
    content_modified: null,
    breadcrumbs: [{ name: personalRoot, title: 'Aanya', kind: 'folder', role: 50 }],
  })
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(status === 200 ? { data } : data), { status })
  globalThis.fetch = async (url: RequestInfo | URL) => {
    const address = new URL(String(url), 'http://suite.test')
    const method = address.pathname.split('.').at(-1) ?? ''
    asked.push(method === 'search' ? address.pathname : method)
    if (failing.has(method))
      return json({ errors: [{ type: 'PermissionError', message: 'Not allowed' }] }, 403)
    if (address.pathname === '/api/suite/account') return json(session)
    if (method === 'get_user_info') return new Response(JSON.stringify({ message: user }))
    if (method === 'search_calendar_events_with_shared')
      return new Response(JSON.stringify({ message: events }))
    if (method === 'get_contact_cards')
      return new Response(JSON.stringify({ message: { rows: [contact], total: 1 } }))
    if (address.pathname === '/api/suite/meet/rooms/search')
      return json([{ name: 'plan-sync', title: 'Plan sync' }])
    const path = address.pathname.replace('/api/suite/drive/', '')
    if (path === 'roots')
      return json({ personal: { node: personalRoot, title: 'Aanya' }, organization: null })
    if (path === 'views/search') {
      searches.push(address.searchParams.get('term') ?? '')
      return json({
        rows: [
          driveNode('plan-doc', 'Quarterly plan', 'document', 'Writer Document'),
          driveNode('plan-folder', 'Plans', 'folder', null),
        ],
        next_cursor: null,
      })
    }
    return json({ errors: [{ type: 'NotFound', message: path }] }, 404)
  }
  return { searches, asked, failing, events, planReview, session }
})

beforeEach(() => {
  net.searches.length = 0
  net.asked.length = 0
  net.failing.clear()
  net.events.splice(0, net.events.length, net.planReview)
  net.session.time_zone = null
  Element.prototype.scrollIntoView = () => {}
})

const mounted: App[] = []
afterEach(() => {
  for (const app of mounted.splice(0)) app.unmount()
  document.body.replaceChildren()
  vi.unstubAllEnvs()
  useSession().expire()
  document.cookie = 'user_id=Guest; path=/'
})

async function mountPalette(
  path: string,
  areas: readonly AreaDefinition[] = [filesArea],
): Promise<Router> {
  const page = { render: () => h('main') }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/mail', component: page, meta: { area: 'mail' } },
      { path: '/home', component: page, meta: { area: 'home' } },
      { path: '/contacts', component: page, meta: { area: 'people' } },
      { path: '/contacts/account/:accountId/contacts/:contactName', component: page },
      { path: '/calendar/account/:accountId/:year/:month/:day', component: page },
      { path: '/meet/:meetingId', component: page },
      { path: '/d/:node/:slug?', component: page },
      { path: '/drive/f/:node/:slug?', component: page, meta: { area: 'files' } },
    ],
  })
  await router.push(path)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(SuiteCommandPalette, { areas }) })
  app.use(createPinia())
  app.use(router)
  app.provide(PALETTE_SEARCH_KEY, paletteSearchSources)
  app.mount(host)
  mounted.push(app)
  return router
}

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
}

const paletteInput = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')

async function openPalette() {
  press(document.body, 'k', { ctrlKey: true })
  await vi.waitFor(() => expect(paletteInput()).not.toBeNull())
  return paletteInput()!
}

async function search(input: HTMLInputElement, term: string, last = 'Quarterly plan') {
  input.value = term
  input.dispatchEvent(new Event('input', { bubbles: true }))
  const dialog = document.querySelector('[role="dialog"]')!
  await vi.waitFor(() => expect(dialog.textContent).toContain(last))
  return [...dialog.querySelectorAll('[data-slot="command-palette-item"]')]
}

const groupLabels = () =>
  [...document.querySelectorAll('[role="dialog"] [role="group"]')].map((group) =>
    group.firstElementChild?.textContent?.trim(),
  )

const everyApp = [filesArea, calendarArea, peopleArea, meetArea]

const rowText = (row: Element) => ({
  name: row.querySelector('[data-slot="command-palette-item-label"]')?.textContent?.trim(),
  folder: row.lastElementChild?.textContent?.trim().replace(/\s/g, ' '),
})

describe('Suite command palette', () => {
  it('opens on Cmd+K on a Mail page, also while typing in a field there', async () => {
    await mountPalette('/mail')
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    press(field, 'k', { ctrlKey: true })
    await vi.waitFor(() => expect(paletteInput()).not.toBeNull())
  })

  it('finds Drive items by name from a page with no search of its own, and opens one with Enter', async () => {
    const router = await mountPalette('/contacts')
    const input = await openPalette()
    expect(input.placeholder).toBe('Search Suite')

    const rows = await search(input, 'plan')
    expect(net.searches).toEqual(['plan'])
    expect(rows.map(rowText)).toEqual([
      { name: 'Quarterly plan', folder: 'My files' },
      { name: 'Plans', folder: 'My files' },
    ])
    expect(rows[0].querySelector('.file-icon-doc')).not.toBeNull()
    expect(rows[1].querySelector('.file-icon-folder')).not.toBeNull()

    await vi.waitFor(() => expect(rows[0].getAttribute('data-state')).toBe('active'))
    press(input, 'Enter')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.path).toBe('/d/plan-doc/quarterly-plan'),
    )
  })

  it('does not load the mail account on a Drive page', async () => {
    await mountPalette('/drive/f/plans')
    expect(Object.keys(getActivePinia()!.state.value)).not.toContain('mail-user')
  })

  it('keeps matching commands above the Drive results', async () => {
    await mountPalette('/contacts')
    const rows = await search(await openPalette(), 'settings')
    expect(rows.map((row) => rowText(row).name)).toEqual(['Settings', 'Quarterly plan', 'Plans'])
    expect(groupLabels()).toEqual(['Suggested', 'Drive'])
  })

  it('finds events, contacts and meeting rooms from Home, grouped by app', async () => {
    await mountPalette('/home', everyApp)
    await search(await openPalette(), 'plan', 'Plan sync')
    await vi.waitFor(() => expect(groupLabels()).toEqual(['Drive', 'Calendar', 'Meet', 'Contacts']))
    const rows = document.querySelectorAll('[role="dialog"] [data-slot="command-palette-item"]')
    expect([...rows].map((row) => rowText(row).name)).toEqual([
      'Quarterly plan',
      'Plans',
      'Plan review',
      'Plan sync',
      'Planner Priya',
    ])
  })

  it('opens a contact found by name from a Drive page', async () => {
    const router = await mountPalette('/drive/f/plans', everyApp)
    const rows = await search(await openPalette(), 'priya', 'Planner Priya')
    const contact = rows.find((row) => rowText(row).name === 'Planner Priya')!
    expect(rowText(contact).folder).toBe('priya@example.com')
    contact.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() =>
      expect(router.currentRoute.value.path).toBe('/contacts/account/acc/contacts/contact-1'),
    )
  })

  it("shows and opens events on the user's own day and time when the browser is in another zone", async () => {
    vi.stubEnv('TZ', 'Asia/Kolkata')
    net.session.time_zone = 'America/Los_Angeles'
    document.cookie = 'user_id=maya%40example.com; path=/'
    await useSession().refresh()
    net.events.splice(
      0,
      net.events.length,
      { ...net.planReview, start: '2026-12-10T03:00:00', time_zone: 'UTC' },
      {
        ...net.planReview,
        id: 'evt-2',
        title: 'Plan holiday',
        start: '2026-12-24T00:00:00',
        duration: 'P1D',
        time_zone: 'UTC',
        show_without_time: 1,
      },
    )
    const router = await mountPalette('/home', [calendarArea])
    const rows = await search(await openPalette(), 'holiday', 'Plan holiday')
    expect(rows.map(rowText)).toEqual([
      { name: 'Plan review', folder: '9 Dec 2026, 7:00 PM' },
      { name: 'Plan holiday', folder: '24 Dec 2026' },
    ])
    rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await vi.waitFor(() =>
      expect(router.currentRoute.value.path).toBe('/calendar/account/acc/2026/12/9'),
    )
  })

  it('skips apps that are not available and shows the rest when one app fails', async () => {
    net.failing.add('get_contact_cards')
    await mountPalette('/home', [filesArea, peopleArea, meetArea])
    await search(await openPalette(), 'sync', 'Plan sync')
    await vi.waitFor(() => expect(groupLabels()).toEqual(['Drive', 'Meet']))
    expect(net.asked).toContain('get_contact_cards')
    expect(net.asked).not.toContain('search_calendar_events_with_shared')
  })
})
