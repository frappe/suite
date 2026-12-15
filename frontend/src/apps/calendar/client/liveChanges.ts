import { eventReaders } from '@/apps/calendar/client/eventReaders'
import type { Realtime } from '@/platform/realtime'
import type { Operation } from '@/platform/transport'

type Invalidate = (matches: (reference: Operation) => boolean) => void

const CALENDAR_CHANGE_WINDOW_MS = 500

const changedElsewhere = new Set([
  ...eventReaders,
  'upcoming_summary',
  'get_invite_details',
  'get_calendars_with_shared',
])

export function subscribeCalendarChanges(
  realtime: Pick<Realtime, 'subscribe'>,
  invalidate: Invalidate,
): void {
  let pending: ReturnType<typeof setTimeout> | undefined
  realtime.subscribe('calendar_changed', () => {
    pending ??= setTimeout(() => {
      pending = undefined
      invalidate(
        (reference) => reference.owner === 'calendar' && changedElsewhere.has(reference.id),
      )
    }, CALENDAR_CHANGE_WINDOW_MS)
  })
}
