import type { Dayjs } from 'dayjs/esm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import PhoneMonth, { type MonthJump } from '@/apps/calendar/components/PhoneMonth.vue'
import dayjs from '@/apps/calendar/utils/dayjs'

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  vi.useRealTimers()
})

function mountMonth(props: Record<string, unknown> = {}) {
  const month = ref(dayjs('2026-11-01'))
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup: () => () =>
      h(PhoneMonth, {
        month: month.value,
        'onUpdate:month': (next: Dayjs) => (month.value = next),
        ...props,
      }),
  })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const dates = root.querySelector<HTMLElement>('.touch-pan-y')!
  Object.defineProperty(dates, 'clientWidth', { value: 350 })
  const touch = (type: string, x: number) =>
    dates.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), {
        touches: type === 'touchend' ? [] : [{ screenX: x, screenY: 300 }],
        changedTouches: [{ screenX: x, screenY: 300 }],
      }),
    )
  const title = () => root.querySelector('.truncate')!.parentElement!.textContent
  const pill = () => root.querySelector<HTMLElement>('button[label]')
  const day = (label: string) =>
    root.querySelector<HTMLElement>(`:not([inert]) > button[aria-label="${label}"]`)!
  return { touch, title, pill, day }
}

describe('the month grid on a phone', () => {
  it('turns by a swipe, naming the next month before the finger lifts, and its pill turns it back', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-15T10:00:00') })
    const home = (month: Dayjs): MonthJump | null =>
      month.isSame('2026-11-01', 'month') ? null : { label: 'Today', to: dayjs('2026-11-01') }
    const { touch, title, pill } = mountMonth({ jump: home })
    expect(title()).toContain('November')
    expect(pill()).toBeNull()

    touch('touchstart', 300)
    touch('touchmove', 280)
    touch('touchmove', 150)
    await nextTick()
    expect(title()).toContain('December')

    touch('touchend', 150)
    await vi.runAllTimersAsync()
    expect(title()).toContain('December')

    pill()!.click()
    await nextTick()
    expect(title()).toContain('November')
    expect(pill()).toBeNull()
  })

  it('marks a span from its first day to its last', () => {
    const { day } = mountMonth({ first: '2026-11-10', last: '2026-11-12' })
    const pressed = (label: string) => day(label).getAttribute('aria-pressed')
    expect(pressed('Monday, 9 November')).toBe('false')
    expect(pressed('Tuesday, 10 November')).toBe('true')
    expect(pressed('Wednesday, 11 November')).toBe('true')
    expect(pressed('Thursday, 12 November')).toBe('true')
    expect(pressed('Friday, 13 November')).toBe('false')
  })
})
