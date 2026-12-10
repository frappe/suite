import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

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

function lines(conflicts: object[]) {
  const root = document.createElement('div')
  const app = createApp({ setup: () => () => h(ConflictNote, { conflicts }) })
  app.mount(root)
  cleanup = () => app.unmount()
  return [...root.querySelectorAll('p')].map((line) => line.textContent?.trim())
}

describe('ConflictNote', () => {
  it('says a holiday and leave as days the writer is away, not as events they overlap', () => {
    const standup = {
      account: 'a1',
      title: 'Standup',
      start: '2026-10-02T10:00:00',
      duration: 'PT30M',
      time_zone: 'UTC',
    }

    expect(
      lines([
        day('holidays', 'Gandhi Jayanti'),
        day('leave', 'Casual Leave', 'Tentative'),
        standup,
      ]),
    ).toEqual([
      "You're off for Gandhi Jayanti",
      "You're on Casual Leave, awaiting approval",
      expect.stringMatching(/^Overlaps Standup, /),
    ])
    expect(lines([day('leave', 'Privilege Leave')])).toEqual(["You're on Privilege Leave"])
  })
})
