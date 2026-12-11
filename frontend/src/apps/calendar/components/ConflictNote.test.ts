import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'

vi.stubGlobal('__', (text: string, args: unknown[] = []) =>
  text.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)])),
)

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

const day = (calendar: string, title: string, status = 'Confirmed') => ({
  account: 'frappe',
  title,
  status,
  start: '2026-10-02T00:00:00',
  duration: 'P1D',
  show_without_time: 1,
  calendars: [{ calendar: `frappe|${calendar}` }],
})

function mount(conflicts: object[], dated = false) {
  const root = document.createElement('div')
  const app = createApp({ setup: () => () => h(ConflictNote, { conflicts, dated }) })
  app.mount(root)
  cleanup = () => app.unmount()
  return root
}
const read = (root: HTMLElement) =>
  [...root.querySelectorAll('p, button')].map((line) => line.textContent?.trim())
const lines = (conflicts: object[], dated = false) => read(mount(conflicts, dated))

describe('ConflictNote', () => {
  const standup = {
    account: 'a1',
    title: 'Standup',
    start: '2026-10-02T10:00:00',
    duration: 'PT30M',
    time_zone: 'UTC',
  }

  it('says a holiday and leave as days the writer is away, not as events they overlap', () => {
    expect(
      lines([
        day('holidays', 'Gandhi Jayanti'),
        day('leave', 'Casual Leave', 'Tentative'),
        standup,
      ]),
    ).toEqual([
      "You're off",
      'Gandhi Jayanti',
      'Casual Leave (awaiting approval)',
      'Overlaps',
      expect.stringMatching(/^Standup, \d/),
    ])
    expect(lines([day('leave', 'Privilege Leave')])).toEqual(["You're on Privilege Leave"])
    const more = ['Review', 'Retro', 'Demo'].map((title) => ({ ...standup, title }))
    expect(lines([standup, ...more])).toEqual([
      'Overlaps',
      expect.stringMatching(/^Standup, \d/),
      expect.stringMatching(/^Review, \d/),
      'and 2 more',
    ])
  })

  it('opens a cut list in place, and folds it again', async () => {
    const titles = ['Standup', 'Review', 'Retro', 'Demo']
    const root = mount(titles.map((title) => ({ ...standup, title })))
    const toggle = () => root.querySelector('button')!
    toggle().click()
    await nextTick()
    expect(read(root)).toEqual([
      'Overlaps',
      ...titles.map((title) => expect.stringMatching(new RegExp(`^${title}, \\d`))),
      'Show less',
    ])
    toggle().click()
    await nextTick()
    expect(read(root).at(-1)).toBe('and 2 more')
  })

  it('names the day of each clash when the form spans several days', () => {
    expect(
      lines(
        [day('holidays', 'Gandhi Jayanti'), day('leave', 'Casual Leave', 'Tentative'), standup],
        true,
      ),
    ).toEqual([
      "You're off",
      'Gandhi Jayanti, Fri 2 Oct',
      'Casual Leave (awaiting approval), Fri 2 Oct',
      'Overlaps',
      'Standup, Fri 2 Oct',
    ])
    expect(lines([standup], true)).toEqual([
      expect.stringMatching(/^Overlaps Standup, Fri 2 Oct, \d+:\d\d–\d+:\d\d [AP]M$/),
    ])
    expect(lines([day('holidays', 'Gandhi Jayanti')], true)).toEqual([
      "You're off on Fri 2 Oct for Gandhi Jayanti",
    ])
    expect(lines([standup, { ...standup, title: 'Review' }], true)).toEqual([
      'Overlaps',
      'Standup, Fri 2 Oct',
      'Review, Fri 2 Oct',
    ])
  })
})
