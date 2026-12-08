import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, type PropType } from 'vue'

import { translationPlugin } from '@/platform/translation'

import BookingPage from './BookingPage.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Alert')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Avatar')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/FormControl')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Skeleton')),
  toast: {},
  Combobox: defineComponent({
    props: {
      modelValue: String,
      label: String,
      // SAFETY: the page passes `{ value, label }` options, as frappe-ui's Combobox takes them.
      options: { type: Array as PropType<{ value: string; label: string }[]>, default: () => [] },
    },
    emits: ['update:modelValue'],
    setup: (props, { emit }) => {
      return () =>
        h('label', [
          props.label,
          h(
            'select',
            {
              value: props.modelValue,
              onChange: (event: Event) =>
                event.target instanceof HTMLSelectElement &&
                emit('update:modelValue', event.target.value),
            },
            props.options.map((option) => h('option', { value: option.value }, option.label)),
          ),
        ])
    },
  }),
}))

const server = vi.hoisted(() => {
  const pages = new Map<string, { slots: string[]; bookable_until: string }>()
  const bookings: Record<string, unknown>[] = []
  globalThis.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
    const address = new URL(String(url), 'http://suite.test')
    const booking = address.pathname.match(
      /^\/api\/suite\/calendar\/booking-pages\/([^/]+)\/bookings$/,
    )
    const bookingPage = booking && pages.get(decodeURIComponent(booking[1]))
    if (bookingPage) {
      // SAFETY: the page sends its booking form as a JSON object.
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      bookings.push(body)
      if (!bookingPage.slots.includes(String(body.start)))
        return new Response(
          JSON.stringify({ errors: [{ type: 'BookingSlotTaken', message: 'Taken' }] }),
          { status: 409 },
        )
      bookingPage.slots = bookingPage.slots.filter((slot) => slot !== body.start)
      const end = new Date(Date.parse(String(body.start)) + 30 * 60_000).toISOString()
      return new Response(
        JSON.stringify({ data: { start: body.start, end, time_zone: body.time_zone } }),
      )
    }
    const match = address.pathname.match(
      /^\/api\/suite\/calendar\/booking-pages\/([^/]+)(\/slots)?$/,
    )
    const page = match && pages.get(decodeURIComponent(match[1]))
    if (!match || !page)
      return new Response(
        JSON.stringify({ errors: [{ type: 'DoesNotExistError', message: 'Not found' }] }),
        { status: 404 },
      )
    const data = match[2]
      ? {
          slots: page.slots.filter((slot) => {
            const at = Date.parse(slot)
            return (
              at >= Date.parse(address.searchParams.get('from')!) &&
              at < Date.parse(address.searchParams.get('to')!) &&
              at < Date.parse(page.bookable_until)
            )
          }),
          bookable_until: page.bookable_until,
        }
      : {
          slug: match[1],
          title: 'Onboarding call',
          description: null,
          length_minutes: 30,
          hosts: [{ full_name: 'Sam Host', user_image: null }],
          questions: [],
          verify_email: false,
        }
    return new Response(JSON.stringify({ data }))
  }
  return { pages, bookings }
})

let cleanup: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T06:00:00Z'))
})

afterEach(() => {
  cleanup?.()
  server.bookings.length = 0
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function open(slug: string, zone: string) {
  const resolved = Intl.DateTimeFormat.prototype.resolvedOptions
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...resolved.call(this), timeZone: zone }
  })
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(BookingPage, { slug }) })
  app.use(translationPlugin).mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  return root
}

const day = (root: HTMLElement, label: string) => {
  const button = root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  if (!button) throw new Error(`No day ${label}`)
  return button
}

const offered = (root: HTMLElement, label: string) =>
  root.querySelector(`button[aria-label="${label}"]`) !== null

const button = (root: HTMLElement, label: string) => {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) => candidate.textContent?.replace(/\s/g, ' ').trim() === label,
  )
  if (!found) throw new Error(`No button ${label}`)
  return found
}

function type(root: HTMLElement, label: string, value: string) {
  const field = [...root.querySelectorAll('label')]
    .find((candidate) => candidate.textContent?.trim().startsWith(label))
    ?.closest('div')
    ?.querySelector('input')
  if (!field) throw new Error(`No field ${label}`)
  field.value = value
  field.dispatchEvent(new Event('input'))
}

async function bookAt(root: HTMLElement, time: string, { typed = false } = {}) {
  button(root, time).click()
  await vi.waitFor(() => expect(button(root, 'Continue').disabled).toBe(false))
  button(root, 'Continue').click()
  await vi.waitFor(() => expect(root.textContent).toContain('Your details'))
  if (!typed) {
    type(root, 'Name', 'Ada Lovelace')
    type(root, 'Email', 'ada@example.com')
  }
  await vi.waitFor(() => expect(button(root, 'Book').disabled).toBe(false))
  button(root, 'Book').click()
}

const freeTimes = (root: HTMLElement) =>
  [...root.querySelectorAll('[aria-label="Free times"] button')].map((button) =>
    button.textContent!.replace(/\s/g, ' ').trim(),
  )

describe('booking page', () => {
  it('puts each slot on the day it falls on in the booker’s zone, and moves it with the zone', async () => {
    server.pages.set('zones', {
      slots: ['2026-11-24T03:30:00Z', '2026-11-24T20:00:00Z'],
      bookable_until: '2026-12-20T00:00:00Z',
    })
    const root = open('zones', 'Asia/Kolkata')

    await vi.waitFor(() => expect(offered(root, 'Tuesday, November 24')).toBe(true))
    expect(offered(root, 'Wednesday, November 25')).toBe(true)
    expect(offered(root, 'Monday, November 23')).toBe(false)
    expect(freeTimes(root)).toEqual(['9:00 AM'])
    day(root, 'Wednesday, November 25').click()
    await vi.waitFor(() => expect(freeTimes(root)).toEqual(['1:30 AM']))

    const zone = root.querySelector('select')!
    zone.value = 'America/Los_Angeles'
    zone.dispatchEvent(new Event('change'))

    await vi.waitFor(() => expect(offered(root, 'Monday, November 23')).toBe(true))
    expect(offered(root, 'Wednesday, November 25')).toBe(false)
    day(root, 'Monday, November 23').click()
    await vi.waitFor(() => expect(freeTimes(root)).toEqual(['7:30 PM']))
    day(root, 'Tuesday, November 24').click()
    await vi.waitFor(() => expect(freeTimes(root)).toEqual(['12:00 PM']))
  })

  it('offers no day without a free slot, nor a month past the last bookable day', async () => {
    server.pages.set('short', {
      slots: ['2026-11-23T04:30:00Z', '2026-11-27T04:30:00Z', '2026-11-28T04:30:00Z'],
      bookable_until: '2026-11-28T18:30:00Z',
    })
    const root = open('short', 'Asia/Kolkata')

    await vi.waitFor(() => expect(offered(root, 'Monday, November 23')).toBe(true))
    expect(offered(root, 'Friday, November 27')).toBe(true)
    expect(offered(root, 'Saturday, November 28')).toBe(true)
    for (const label of ['Tuesday, November 24', 'Sunday, November 29', 'Monday, November 30'])
      expect(offered(root, label)).toBe(false)
    expect(root.querySelector<HTMLButtonElement>('[aria-label="Next month"]')!.disabled).toBe(true)
    expect(root.querySelector<HTMLButtonElement>('[aria-label="Previous month"]')!.disabled).toBe(
      true,
    )
  })

  it('books the picked time in the booker’s zone, and sends them back to the times with their details kept when it was just taken', async () => {
    server.pages.set('book', {
      slots: ['2026-11-24T03:30:00Z', '2026-11-24T04:30:00Z'],
      bookable_until: '2026-12-20T00:00:00Z',
    })
    const root = open('book', 'Asia/Kolkata')
    await vi.waitFor(() => expect(freeTimes(root)).toEqual(['9:00 AM', '10:00 AM']))
    server.pages.get('book')!.slots.shift()

    await bookAt(root, '9:00 AM')
    await vi.waitFor(() => expect(root.textContent).toContain('That time was just taken'))
    await vi.waitFor(() => expect(freeTimes(root)).toEqual(['10:00 AM']))

    await bookAt(root, '10:00 AM', { typed: true })
    await vi.waitFor(() => expect(root.textContent).toContain('You are booked'))
    expect(server.bookings.at(-1)).toEqual({
      start: '2026-11-24T04:30:00Z',
      time_zone: 'Asia/Kolkata',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      answers: {},
      code: null,
      slot_hint: null,
    })
  })

  it('says a page the server does not know does not exist', async () => {
    const root = open('switched-off', 'Asia/Kolkata')

    await vi.waitFor(() => expect(root.textContent).toContain('This booking page does not exist'))
    expect(root.querySelector('[aria-label="Free times"]')).toBeNull()
  })
})
