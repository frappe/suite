import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import MobileCalendar from '@/apps/calendar/components/mobile/MobileCalendar.vue'

vi.mock('@/platform/idle', () => ({ whenIdle: (run: () => void) => run() }))
const sheets = vi.hoisted((): string[] => [])
vi.mock('@/platform/area-sidebar', () => ({
  openAreaSidebar: (area: string) => sheets.push(area),
}))

const translate = (text: string) => text
vi.stubGlobal('__', translate)

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  vi.useRealTimers()
})

function mount(selectDate: (date: string) => void) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup: () => () =>
      h(MobileCalendar, {
        events: [],
        selected: '2026-11-15',
        view: 'month',
        now: new Date('2026-11-15'),
        calendarColor: () => 'blue',
        onSelectDate: selectDate,
      }),
  })
  app.config.globalProperties.__ = translate
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const box = root.querySelector<HTMLElement>('.phone-calendar')!
  Object.defineProperty(box, 'clientWidth', { value: 400 })
  const touch = (type: string, x: number) =>
    box.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), {
        [type === 'touchend' ? 'changedTouches' : 'touches']: [{ screenX: x, screenY: 300 }],
        touches: type === 'touchend' ? [] : [{ screenX: x, screenY: 300 }],
      }),
    )
  return { root, touch }
}

const header = (root: Element) =>
  root.querySelector('button[aria-label$="pick a date"]')!.textContent

describe('the calendar on a phone', () => {
  it('opens the views and calendars from the ☰ before the title', async () => {
    const { root } = mount(() => {})
    await nextTick()
    root.querySelector<HTMLElement>('button[aria-label="Menu"]')!.click()
    expect(sheets).toEqual(['calendar'])
  })
})

describe('swiping the month on a phone', () => {
  it('names the month a release would land on once the drag has gone far enough', async () => {
    vi.useFakeTimers()
    const picked: string[] = []
    const { root, touch } = mount((date) => picked.push(date))
    await nextTick()
    expect(header(root)).toContain('November')

    touch('touchstart', 300)
    touch('touchmove', 250)
    await nextTick()
    expect(header(root)).toContain('November')

    touch('touchmove', 100)
    await nextTick()
    expect(header(root)).toContain('December')

    touch('touchmove', 260)
    await nextTick()
    expect(header(root)).toContain('November')

    touch('touchmove', 100)
    touch('touchend', 100)
    await vi.runAllTimersAsync()
    expect(picked).toEqual(['2026-12-15'])
  })
})

describe('touching a day on a phone', () => {
  // frappe-ui is stubbed here, so the grid is drawn as it draws a month: a day in a
  // week row, holding the number that opens the day.
  const day = (root: Element) => {
    const calendar = root.querySelector('[data-pane="0"] > div:last-child')!
    calendar.innerHTML = '<div data-week-row><div><button>20</button></div></div>'
    return calendar.querySelector<HTMLElement>('[data-week-row] > div')!
  }
  const outlined = (root: Element) => !!root.querySelector('[data-press-band]:not([data-released])')
  const touch = (on: Element, type: string, x = 100, y = 300) =>
    on.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
        touches: type === 'touchend' ? [] : [{ screenX: x, screenY: y }],
        changedTouches: [{ screenX: x, screenY: y }],
      }),
    )

  it('outlines the day once the finger has rested on it, and lets it go as it lifts', async () => {
    vi.useFakeTimers()
    const { root } = mount(() => {})
    await nextTick()
    const cell = day(root)

    touch(cell, 'touchstart')
    vi.advanceTimersByTime(150)
    expect(outlined(root)).toBe(true)
    // The day keeps its place in the week, which is how TimeOffGround finds it.
    expect(cell.parentElement!.firstElementChild).toBe(cell)
    touch(cell, 'touchend')
    expect(outlined(root)).toBe(false)
  })

  it('flashes the day for a tap quicker than the outline waits', async () => {
    vi.useFakeTimers()
    const { root } = mount(() => {})
    await nextTick()
    const cell = day(root)

    touch(cell, 'touchstart')
    touch(cell, 'touchend')
    expect(outlined(root)).toBe(true)
    vi.advanceTimersByTime(150)
    expect(outlined(root)).toBe(false)
  })

  it('shows nothing when the finger sets off on a scroll or a swipe', async () => {
    vi.useFakeTimers()
    const { root } = mount(() => {})
    await nextTick()
    const cell = day(root)

    touch(cell, 'touchstart', 100, 300)
    expect(outlined(root)).toBe(false)
    touch(cell, 'touchmove', 100, 330)
    vi.advanceTimersByTime(150)
    expect(outlined(root)).toBe(false)
    touch(cell, 'touchend', 100, 360)
    vi.advanceTimersByTime(150)
    expect(outlined(root)).toBe(false)
  })

  it("outlines a week's all-day cell, where a tap makes an all-day event", async () => {
    vi.useFakeTimers()
    const { root } = mount(() => {})
    await nextTick()
    const calendar = root.querySelector('[data-pane="0"] > div:last-child')!
    calendar.innerHTML =
      '<div data-day-columns="7"><div class="cell" data-date-attr="d"></div></div>'

    touch(calendar.querySelector('.cell')!, 'touchstart')
    vi.advanceTimersByTime(150)
    expect(outlined(root)).toBe(true)
  })

  it('leaves the day alone when the touch is on its number, which opens the day', async () => {
    const { root } = mount(() => {})
    await nextTick()
    const cell = day(root)

    vi.useFakeTimers()
    touch(cell.querySelector('button')!, 'touchstart')
    vi.advanceTimersByTime(150)
    expect(outlined(root)).toBe(false)
  })
})
