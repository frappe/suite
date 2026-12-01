import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import { api, client } from '@/api'
import { translationPlugin } from '@/platform/translation'

import BookingPagesSettings from './BookingPagesSettings.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/FormControl')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/SettingsDialog')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Switch')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
}))

interface ShownFeedback {
  confirm: Mock<(options: { title: string; message?: string }) => Promise<boolean>>
  toasts: string[]
}
const feedback = vi.hoisted((): ShownFeedback => ({
  confirm: vi.fn(async () => true),
  toasts: [],
}))
vi.mock('@/platform/feedback', async () => {
  const { defineComponent, h } = await import('vue')
  const passThrough = defineComponent({
    setup:
      (_, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
  return {
    confirm: feedback.confirm,
    toast: {
      success: (message: string) => feedback.toasts.push(message),
      error: (message: string) => feedback.toasts.push(message),
    },
    failureLine: (error: Error | null) => error?.message,
    Dropdown: passThrough,
    ContextMenu: passThrough,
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
}

const server = vi.hoisted(() => {
  const state: StubServer = { pages: [], writes: [], refusal: undefined }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  globalThis.fetch = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(url), 'http://suite.test').pathname
    const method = init.method ?? 'GET'
    if (path.endsWith('.get_timezones'))
      return json({ message: { timezones: ['Asia/Kolkata', 'Europe/Berlin'] } })
    const [, page] = path.split('/api/suite/calendar/booking-pages')[1]?.split('/') ?? []
    if (!path.startsWith('/api/suite/calendar/booking-pages'))
      return json({ errors: [{ type: 'NotFound', message: path }] }, 404)
    if (method === 'GET') return json({ data: state.pages })

    const body = init.body ? JSON.parse(String(init.body)) : undefined
    state.writes.push({ method, page, body })
    if (state.refusal) return json({ errors: [state.refusal] }, 400)
    if (method === 'POST') {
      const created = { ...state.pages[0], ...body, name: 'created', enabled: true }
      state.pages.unshift(created)
      return json({ data: created })
    }
    const found = state.pages.find((row) => row.name === page)
    if (!found) return json({ errors: [{ type: 'DoesNotExistError', message: 'Gone' }] }, 404)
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
    length: 30,
    slot_interval: 'Length',
    buffer: 0,
    minimum_notice: 240,
    days_ahead: 30,
    time_zone: 'Asia/Kolkata',
    weekly_hours: [{ weekday: 'Monday', start_time: '09:00', end_time: '17:00' }],
    ...overrides,
  }
}

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  server.pages = []
  server.writes = []
  server.refusal = undefined
  feedback.confirm.mockClear()
  feedback.toasts = []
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
  server.pages = pages
  await client.query(api.calendar.bookingPages.list, {})
  const root = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(BookingPagesSettings) })
  app.use(translationPlugin)
  app.config.errorHandler = () => undefined
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const shown = pages.length ? String(pages[0]?.title) : 'No booking pages yet'
  await vi.waitFor(() => expect(root.textContent).toContain(shown))
  await settled()
  return root
}

function button(root: HTMLElement, name: string) {
  const found = [...root.querySelectorAll('button')].find(
    (candidate) =>
      candidate.getAttribute('aria-label') === name || candidate.textContent?.trim() === name,
  )
  if (!found) throw new Error(`No button named ${name}`)
  return found
}

function openPage(root: HTMLElement, title: string) {
  const row = [...root.querySelectorAll('button')].find(
    (candidate) => candidate.querySelector('span span')?.textContent?.trim() === title,
  )
  if (!row) throw new Error(`No row for ${title}`)
  row.click()
  return nextTick()
}

function shown(root: HTMLElement, text: string) {
  const found = [...root.querySelectorAll('*')].find(
    (candidate) => candidate.childElementCount === 0 && candidate.textContent?.trim() === text,
  )
  if (!found) throw new Error(`Nothing shows ${text}`)
  return found
}

function field(root: HTMLElement, label: string) {
  const named = [...root.querySelectorAll('label')].find((candidate) =>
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

async function submit(root: HTMLElement) {
  root.querySelector('form')?.requestSubmit()
  await settled()
}

describe('Booking page settings', () => {
  it('fills a new page’s link from its title until the host edits it, and sends the hours as set', async () => {
    const root = await render()
    button(root, 'New page').click()
    await nextTick()

    await type(field(root, 'Title'), 'Onboarding Call: Q1')
    expect(field(root, 'Link').value).toBe('onboarding-call-q1')

    await type(field(root, 'Link'), 'welcome')
    await type(field(root, 'Title'), 'Onboarding call')
    expect(field(root, 'Link').value).toBe('welcome')

    button(root, 'Add hours on Saturday').click()
    await nextTick()
    await submit(root)

    expect(server.writes).toHaveLength(1)
    expect(server.writes[0]).toMatchObject({
      method: 'POST',
      body: { title: 'Onboarding call', slug: 'welcome' },
    })
    expect(server.writes[0]?.body?.weekly_hours).toEqual([
      ...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((weekday) => ({
        weekday,
        start_time: '09:00',
        end_time: '17:00',
      })),
      { weekday: 'Saturday', start_time: '09:00', end_time: '17:00' },
    ])
  })

  it('warns that the old link stops working before a changed slug is saved', async () => {
    const root = await render(page())
    await openPage(root, 'Intro call')
    await type(field(root, 'Link'), 'hello')

    feedback.confirm.mockResolvedValueOnce(false)
    await submit(root)
    expect(feedback.confirm).toHaveBeenCalledOnce()
    expect(feedback.confirm.mock.calls[0]?.[0].message).toContain('/book/intro-call')
    expect(server.writes).toEqual([])

    await submit(root)
    expect(server.writes).toMatchObject([
      { method: 'PATCH', page: 'intro', body: { slug: 'hello' } },
    ])
  })

  it('saves an unchanged slug without asking', async () => {
    const root = await render(page())
    await openPage(root, 'Intro call')
    await type(field(root, 'Title'), 'Intro chat')
    await submit(root)

    expect(feedback.confirm).not.toHaveBeenCalled()
    expect(server.writes).toMatchObject([
      { method: 'PATCH', body: { title: 'Intro chat', slug: 'intro-call' } },
    ])
  })

  it('shows a taken slug under the link and overlapping hours under the weekly hours', async () => {
    const root = await render(page())
    await openPage(root, 'Intro call')
    const hours = () => root.querySelector('fieldset')?.textContent ?? ''

    server.refusal = { type: 'BookingSlugRefused', message: 'Another booking page is at intro.' }
    await type(field(root, 'Link'), 'intro')
    await submit(root)
    const refusal = shown(root, 'Another booking page is at intro.')
    expect(field(root, 'Link').compareDocumentPosition(refusal)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(refusal.compareDocumentPosition(field(root, 'Description'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(hours()).not.toContain('Another booking page')

    server.refusal = { type: 'BookingHoursRefused', message: 'The hours on Monday overlap.' }
    await submit(root)
    expect(hours()).toContain('The hours on Monday overlap.')
    expect(root.textContent).not.toContain('Another booking page is at intro.')
  })

  it('switches a page off from the list', async () => {
    const root = await render(page())
    button(root, 'Take bookings on Intro call').click()
    await settled()

    expect(server.writes).toMatchObject([
      { method: 'PATCH', page: 'intro', body: { enabled: false } },
    ])
    expect(button(root, 'Take bookings on Intro call').getAttribute('aria-checked')).toBe('false')
  })

  it('copies the page’s public link', async () => {
    const writeText = vi.fn(async (_text: string) => undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    const root = await render(page())
    button(root, 'Copy link to Intro call').click()
    await settled()

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/book/intro-call`)
  })
})
