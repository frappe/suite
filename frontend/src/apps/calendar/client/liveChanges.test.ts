import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { Realtime } from '@/platform/realtime'
import type { Operation } from '@/platform/transport'

import { subscribeCalendarChanges } from './liveChanges'

const reference = (owner: string, id: string) => fromPartial<Operation>({ owner, id })

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('reads the calendar grid again once for a burst of changes made elsewhere', () => {
  const subscribe = vi.fn<(event: string, handler: (payload: unknown) => void) => () => void>()
  const invalidate = vi.fn<(matches: (reference: Operation) => boolean) => void>()
  subscribeCalendarChanges(fromPartial<Realtime>({ subscribe }), invalidate)
  const send = () => {
    for (const [event, handler] of subscribe.mock.calls)
      if (event === 'calendar_changed') handler({})
  }

  send()
  send()
  vi.advanceTimersByTime(500)

  expect(invalidate).toHaveBeenCalledTimes(1)
  const matches = invalidate.mock.calls[0]![0]
  expect(matches(reference('calendar', 'get_calendar_events_with_shared'))).toBe(true)
  expect(matches(reference('calendar', 'upcoming_summary'))).toBe(true)
  expect(matches(reference('calendar', 'booking_pages_list'))).toBe(false)
  expect(matches(reference('mail', 'get_calendar_events_with_shared'))).toBe(false)
})
