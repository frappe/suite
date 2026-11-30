import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import MiniMonth from '@/apps/calendar/components/MiniMonth.vue'
import dayjs from '@/apps/calendar/utils/dayjs'

vi.mock('@/apps/calendar/composables/useEventDensity', () => ({
  useEventDensity: () => ({ events: ref([]) }),
}))

const translate = (text: string) => text
vi.stubGlobal('__', translate)

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  vi.useRealTimers()
})

function mountPicker() {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup: () => () =>
      h(MiniMonth, { month: 10, year: 2026, calendarColor: () => 'blue', touch: true }),
  })
  app.config.globalProperties.__ = translate
  app.provide('$dayjs', dayjs)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const dates = root.querySelector<HTMLElement>('div.relative.touch-pan-y')!
  Object.defineProperty(dates, 'clientWidth', { value: 350 })
  const touch = (type: string, x: number) =>
    dates.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), {
        touches: type === 'touchend' ? [] : [{ screenX: x, screenY: 300 }],
        changedTouches: [{ screenX: x, screenY: 300 }],
      }),
    )
  const title = () => root.querySelector('.font-medium')!.parentElement!.textContent
  return { root, touch, title }
}

describe('the date picker on a phone', () => {
  it('turns its month by a swipe, naming the next one before the finger lifts, and Today turns it back', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-15') })
    const { root, touch, title } = mountPicker()
    expect(root.querySelector('[icon="lucide-chevron-left"]')).toBeNull()
    expect(title()).toContain('November')

    touch('touchstart', 300)
    touch('touchmove', 280)
    touch('touchmove', 150)
    await nextTick()
    expect(title()).toContain('December')

    touch('touchend', 150)
    await vi.runAllTimersAsync()
    expect(title()).toContain('December')

    root.querySelector<HTMLElement>('[label="Today"]')!.click()
    await nextTick()
    expect(title()).toContain('November')
  })
})
