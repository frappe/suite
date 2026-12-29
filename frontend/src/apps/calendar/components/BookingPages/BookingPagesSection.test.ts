import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createApp, Fragment, h, nextTick, type VNode } from 'vue'

import { api, client } from '@/api'
import { translationPlugin } from '@/platform/translation'

import BookingListDialog from './BookingListDialog.vue'
import BookingPageDialog from './BookingPageDialog.vue'
import BookingPagesSection from './BookingPagesSection.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Avatar')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Badge')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Combobox')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Dialog')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/FormControl')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Select')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/SettingsDialog')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Skeleton')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Sidebar')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Switch')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TabButtons')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Tooltip')),
}))

interface ToastAction {
  label: string
  onClick: () => unknown
}
interface ShownFeedback {
  confirm: Mock<(options: { title: string; message?: string }) => Promise<boolean>>
  toasts: string[]
  actions: ToastAction[]
}
const feedback = vi.hoisted((): ShownFeedback => ({
  confirm: vi.fn(async () => true),
  toasts: [],
  actions: [],
}))

interface MenuOption {
  label: string
  onClick?: () => void
}
interface MenuGroup {
  options: MenuOption[]
}

vi.mock('@/platform/feedback', async () => {
  const { defineComponent, h } = await import('vue')
  const menu = defineComponent({
    props: { options: { type: Array<MenuGroup>, default: () => [] } },
    setup:
      (props, { slots }) =>
      () =>
        h('div', [
          slots.default?.(),
          ...props.options
            .flatMap((group) => group.options)
            .map((option) =>
              h('button', { type: 'button', onClick: () => option.onClick?.() }, option.label),
            ),
        ]),
  })
  return {
    confirm: feedback.confirm,
    copyLink: (url: string) => navigator.clipboard.writeText(url),
    toast: {
      success: (message: string, options?: { action?: ToastAction }) => {
        feedback.toasts.push(message)
        if (options?.action) feedback.actions.push(options.action)
      },
      error: (message: string) => feedback.toasts.push(message),
    },
    failureLine: (error: Error | null) => error?.message,
    Dropdown: menu,
  }
})

interface Write {
  method: string
  page: string | undefined
  body: Record<string, unknown> | undefined
}

interface StubServer {
  pages: Record<string, unknown>[]
  writes: Write[]
  refusal: { type: string; message: string } | undefined
  bookings: Record<string, unknown>[]
}

const server = vi.hoisted(() => {
  const state: StubServer = { pages: [], writes: [], refusal: undefined, bookings: [] }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  globalThis.fetch = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(url), 'http://suite.test').pathname
    const method = init.method ?? 'GET'
    if (path.endsWith('.get_timezones'))
      return json({ message: { timezones: ['Asia/Kolkata', 'Europe/Berlin'] } })
    const [, page, part] = path.split('/api/suite/calendar/booking-pages')[1]?.split('/') ?? []
    if (!path.startsWith('/api/suite/calendar/booking-pages'))
      return json({ errors: [{ type: 'NotFound', message: path }] }, 404)
    if (method === 'GET' && part === 'bookings') return json({ data: state.bookings })
    if (method === 'GET') return json({ data: state.pages })
    if (method === 'POST' && part === 'bookings') {
      const body = JSON.parse(String(init.body))
      state.writes.push({ method, page, body })
      const found = state.bookings.find((row) => path.includes(`/bookings/${row.name}/`))
      Object.assign(found ?? {}, { cancelled: true, cancel_reason: body.reason })
      return json({ data: found })
    }

    const body = init.body ? JSON.parse(String(init.body)) : undefined
    state.writes.push({ method, page, body })
    if (state.refusal) return json({ errors: [state.refusal] }, 400)
    if (method === 'POST') {
      const created = {
        calendar: 'host|work',
        ...state.pages[0],
        ...body,
        name: 'created',
        enabled: true,
      }
      state.pages.unshift(created)
      return json({ data: created })
    }
    const found = state.pages.find((row) => row.name === page)
    if (!found) return json({ errors: [{ type: 'DoesNotExistError', message: 'Gone' }] }, 404)
    if (method === 'DELETE') {
      state.pages = state.pages.filter((row) => row !== found)
      return json({ data: { count: 1 } })
    }
    Object.assign(found, body)
    return json({ data: found })
  }
  return state
})

function page(overrides: Record<string, unknown> = {}) {
  return {
    name: 'intro',
    title: 'Intro call',
    slug: 'intro-call',
    enabled: true,
    description: null,
    event_title: null,
    length: 30,
    slot_interval: 'Length',
    buffer: 0,
    minimum_notice: 240,
    days_ahead: 30,
    time_zone: 'Asia/Kolkata',
    weekly_hours: [{ weekday: 'Monday', start_time: '09:00', end_time: '17:00' }],
    questions: [],
    meet: 'New room',
    meet_room: null,
    verify_email: false,
    calendar: 'host|work',
    ...overrides,
  }
}

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  server.pages = []
  server.writes = []
  server.refusal = undefined
  server.bookings = []
  feedback.confirm.mockClear()
  feedback.toasts = []
  feedback.actions = []
})

async function settled() {
  await vi.waitFor(async () => {
    await nextTick()
    expect(document.querySelector('[role="status"]')).toBeNull()
  })
  await new Promise((resolve) => setTimeout(resolve))
  await nextTick()
}

async function render(...pages: Record<string, unknown>[]) {
  return mount(() => h(BookingPagesSection, { isMobile: false }), pages)
}

async function mount(view: () => VNode, pages: Record<string, unknown>[]) {
  server.pages = pages
  await client.query(api.calendar.bookingPages.list, {})
  const root = document.body.appendChild(document.createElement('div'))
  const app = createApp({
    render: () => h(Fragment, [view(), h(BookingPageDialog)]),
  })
  app.use(translationPlugin)
  app.config.errorHandler = () => undefined
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  await vi.waitFor(() => expect(root.textContent).toContain('Booking pages'))
  await settled()
  return root
}

function button(name: string) {
  const found = [...document.body.querySelectorAll('button')].find(
    (candidate) =>
      candidate.getAttribute('aria-label') === name || candidate.textContent?.trim() === name,
  )
  if (!found) throw new Error(`No button named ${name}`)
  return found
}

function pageRow(title: string) {
  const row = [...document.body.querySelectorAll('[data-slot="sidebar-item"] button')].find(
    (candidate) => candidate.textContent?.includes(title),
  )
  if (!(row instanceof HTMLElement)) throw new Error(`No row for ${title}`)
  return row
}

async function openPage(title: string) {
  const edit = [
    ...(pageRow(title).closest('[data-slot="sidebar-item"]')?.querySelectorAll('button') ?? []),
  ].find((candidate) => candidate.textContent?.trim() === 'Edit')
  if (!edit) throw new Error(`No Edit for ${title}`)
  edit.click()
  await settled()
}

function shown(text: string) {
  const found = [...document.body.querySelectorAll('*')].find(
    (candidate) => candidate.childElementCount === 0 && candidate.textContent?.trim() === text,
  )
  if (!found) throw new Error(`Nothing shows ${text}`)
  return found
}

function field(label: string) {
  const named = [...document.body.querySelectorAll('label')].find((candidate) =>
    candidate.textContent?.trim().startsWith(label),
  )
  const input = named?.htmlFor ? document.getElementById(named.htmlFor) : undefined
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement))
    throw new Error(`No field labelled ${label}`)
  return input
}

async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input'))
  input.dispatchEvent(new Event('change'))
  await nextTick()
}

async function submit() {
  document.body.querySelector('form')?.requestSubmit()
  await settled()
}

describe('Booking pages in the Calendar sidebar', () => {
  it('fills a new page’s link from its title until the host edits it, sends the hours as set, and offers the new link to copy', async () => {
    const root = await render()
    const controls = [...root.querySelectorAll('button')].filter(
      (candidate) =>
        candidate.getAttribute('aria-label') === 'New booking page' ||
        candidate.textContent?.trim() === 'New booking page',
    )
    expect(controls.map((control) => control.textContent?.trim())).toEqual(['New booking page'])
    controls[0]?.click()
    await settled()

    await type(field('Title'), 'Onboarding Call: Q1')
    expect(field('Link').value).toBe('onboarding-call-q1')

    await type(field('Link'), 'welcome')
    await type(field('Title'), 'Onboarding call')
    expect(field('Link').value).toBe('welcome')

    button('Saturday').click()
    await nextTick()
    await submit()
    expect(server.writes).toEqual([])
    expect(button('Back')).toBeTruthy()

    feedback.confirm.mockResolvedValueOnce(false)
    await submit()
    expect(feedback.confirm.mock.calls[0]?.[0].message).toContain('/book/welcome')
    expect(server.writes).toEqual([])

    await submit()
    expect(server.writes).toHaveLength(1)
    expect(server.writes[0]).toMatchObject({
      method: 'POST',
      body: { title: 'Onboarding call', slug: 'welcome', meet: 'New room' },
    })
    expect(server.writes[0]?.body?.weekly_hours).toEqual([
      ...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((weekday) => ({
        weekday,
        start_time: '09:00',
        end_time: '17:00',
      })),
      { weekday: 'Saturday', start_time: '09:00', end_time: '17:00' },
    ])

    const writeText = vi.fn(async (_text: string) => undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    expect(feedback.actions.map((action) => action.label)).toEqual(['Copy link'])
    await feedback.actions[0]?.onClick()
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/book/welcome`)
  })

  it('says the old link stops working while the slug is changed, and saves without asking', async () => {
    await render(page())
    await openPage('Intro call')
    await type(field('Link'), 'hello')
    expect(document.body.textContent).toContain('/book/intro-call, will stop working')

    await submit()
    await submit()
    expect(feedback.confirm).not.toHaveBeenCalled()
    expect(server.writes).toMatchObject([
      { method: 'PATCH', page: 'intro', body: { slug: 'hello' } },
    ])
  })

  it('continues to the booking form before saving, and saves an unchanged slug without asking', async () => {
    await render(page())
    await openPage('Intro call')
    await type(field('Title'), 'Intro chat')
    await submit()
    expect(server.writes).toEqual([])
    expect(button('Back')).toBeTruthy()

    await submit()

    expect(feedback.confirm).not.toHaveBeenCalled()
    expect(server.writes).toMatchObject([
      { method: 'PATCH', body: { title: 'Intro chat', slug: 'intro-call' } },
    ])
  })

  it('shows a taken slug under the link and overlapping hours under the weekly hours', async () => {
    await render(page())
    await openPage('Intro call')
    const hours = () => document.body.querySelector('fieldset')?.textContent ?? ''

    server.refusal = { type: 'BookingSlugRefused', message: 'Another booking page is at intro.' }
    await type(field('Link'), 'intro')
    await submit()
    await submit()
    const refusal = shown('Another booking page is at intro.')
    expect(field('Link').compareDocumentPosition(refusal)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(refusal.compareDocumentPosition(field('Description'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(hours()).not.toContain('Another booking page')

    server.refusal = { type: 'BookingHoursRefused', message: 'The hours on Monday overlap.' }
    await submit()
    await submit()
    expect(hours()).toContain('The hours on Monday overlap.')
    expect(document.body.textContent).not.toContain('Another booking page is at intro.')
  })

  it('turns a page off from its menu and shows it as off', async () => {
    const root = await render(page())
    expect(root.textContent).not.toContain('Off')

    button('Turn off').click()
    await settled()

    expect(server.writes).toMatchObject([
      { method: 'PATCH', page: 'intro', body: { enabled: false } },
    ])
    expect(shown('Off')).toBeTruthy()
    expect(button('Turn on')).toBeTruthy()
  })

  it('deletes a page from its menu only once the host confirms', async () => {
    await render(page())

    feedback.confirm.mockResolvedValueOnce(false)
    button('Delete').click()
    await settled()
    expect(server.writes).toEqual([])

    button('Delete').click()
    await settled()
    expect(feedback.confirm).toHaveBeenCalledTimes(2)
    expect(server.writes).toMatchObject([{ method: 'DELETE', page: 'intro' }])
  })

  it('copies and opens the page’s public link', async () => {
    const writeText = vi.fn(async (_text: string) => undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    await render(page())

    button('Copy link').click()
    await settled()
    button('Open page').click()

    const link = `${window.location.origin}/book/intro-call`
    expect(writeText).toHaveBeenCalledWith(link)
    expect(open).toHaveBeenCalledWith(link, '_blank', 'noopener')
    open.mockRestore()
  })

  it('shows a page’s settings on the phone, with no bookings and no way to change them', async () => {
    const booking = (name: string, days: number, extra: Record<string, unknown> = {}) => {
      const start = new Date(Date.now() + days * 86_400_000)
      return {
        name,
        booker_name: name,
        booker_email: `${name.toLowerCase()}@example.com`,
        start: start.toISOString(),
        end: new Date(start.getTime() + 30 * 60_000).toISOString(),
        cancelled: false,
        cancel_reason: null,
        answers: [],
        account: 'host',
        event_id: `event-${name}`,
        ...extra,
      }
    }
    server.bookings = [
      booking('Ada', 1, { answers: [{ question: 'Topic', answer: 'Pricing' }] }),
      booking('Grace', -2, { cancelled: true, cancel_reason: 'Ill' }),
    ]
    const root = await mount(() => h(BookingPagesSection, { isMobile: true }), [page()])
    const row = [...root.querySelectorAll('button')].find((candidate) =>
      candidate.textContent?.includes('Intro call'),
    )
    row?.click()
    await settled()

    expect(shown('Monday').nextElementSibling?.textContent).toBe('9:00 AM – 5:00 PM')
    const sheet = shown('Monday').closest('[role="dialog"]')
    const labels = [
      ...root.querySelectorAll('button'),
      ...(sheet?.querySelectorAll('button') ?? []),
    ].map((candidate) => (candidate.getAttribute('aria-label') ?? candidate.textContent)?.trim())
    expect(labels).toContain('Copy link')
    for (const change of ['New booking page', 'Edit', 'Turn off', 'Delete', 'Save'])
      expect(labels).not.toContain(change)

    expect(sheet?.textContent).not.toContain('Ada')
  })

  it('lists a page’s bookings by tab, and opens one', async () => {
    const booking = (name: string, days: number, extra: Record<string, unknown> = {}) => {
      const start = new Date(Date.now() + days * 86_400_000)
      return {
        name,
        booker_name: name,
        booker_email: `${name.toLowerCase()}@example.com`,
        start: start.toISOString(),
        end: new Date(start.getTime() + 30 * 60_000).toISOString(),
        cancelled: false,
        cancel_reason: null,
        answers: [],
        account: 'host',
        event_id: `event-${name}`,
        ...extra,
      }
    }
    server.bookings = [
      booking('Ada', 1, { answers: [{ question: 'Topic', answer: 'Pricing' }] }),
      booking('Grace', -2, { cancelled: true, cancel_reason: 'Ill' }),
      booking('Linus', 3, { cancelled: true }),
    ]
    await mount(
      () => h(Fragment, [h(BookingPagesSection, { isMobile: false }), h(BookingListDialog)]),
      [page()],
    )
    pageRow('Intro call').click()
    await settled()
    const sheet = button('Past').closest('[role="dialog"]')

    expect(sheet?.textContent).toContain('Ada')
    expect(sheet?.textContent).not.toContain('Grace')
    expect(sheet?.textContent).not.toContain('Linus')
    expect(sheet?.textContent).not.toContain('Pricing')

    button('Past').click()
    await nextTick()
    expect(sheet?.textContent).toContain('No past bookings.')
    expect(sheet?.textContent).not.toContain('Grace')

    button('Cancelled').click()
    await nextTick()
    const listed = sheet?.textContent ?? ''
    expect(listed).not.toContain('Ada')
    expect(listed).toContain('Linus')
    expect(listed.indexOf('Linus')).toBeLessThan(listed.indexOf('Grace'))

    button('Upcoming').click()
    await nextTick()
    const booked = [...(sheet?.querySelectorAll('button') ?? [])].find((candidate) =>
      candidate.textContent?.includes('Ada'),
    )
    booked?.click()
    await nextTick()
    expect(shown('Topic').nextElementSibling?.textContent?.trim()).toBe('Pricing')
    expect(shown('ada@example.com')).toBeTruthy()

    expect(button('Show in calendar')).toBeTruthy()
    button('Cancel booking').click()
    await nextTick()
    await type(field('Reason (optional)'), ' Out sick ')
    button('Cancel booking').click()
    await settled()
    expect(server.writes).toEqual([{ method: 'POST', page: 'intro', body: { reason: 'Out sick' } }])
    expect(shown('Reason for cancelling').nextElementSibling?.textContent?.trim()).toBe('Out sick')
    expect(() => button('Cancel booking')).toThrow()

    button('Back to bookings').click()
    await nextTick()
    expect(document.body.textContent).not.toContain('Pricing')
  })
})
