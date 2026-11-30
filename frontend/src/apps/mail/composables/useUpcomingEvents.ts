import { effectScope, ref, watch } from 'vue'

import { userStore as calendarUserStore } from '@/apps/calendar/stores/user'
import dayjs from '@/apps/calendar/utils/dayjs'
import { isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { userStore } from '@/apps/mail/stores/user'
import { userTimeZone } from '@/platform/time-zone'

const selectedEvent = ref<any>(null)
let started = false

export type CardAnchor = { element: Element; side: 'right' | 'bottom' }
const cardAnchor = ref<CardAnchor | null>(null)

const withInstanceDate = (event: any) => ({
  ...event,
  date: dayjs(event.start).format('YYYY-MM-DD'),
})

const openEvent = (event: any, { anchor }: { anchor?: CardAnchor } = {}) => {
  if (anchor) cardAnchor.value = anchor
  selectedEvent.value = withInstanceDate(event)
}

export function useUpcomingEvents() {
  if (!started) {
    started = true
    effectScope(true).run(() => {
      const store = userStore()

      watch(
        () => store.accountId,
        () => (selectedEvent.value = null),
      )

      watch(selectedEvent, (event) => (event ? calendarUserStore() : (cardAnchor.value = null)))
    })
  }

  return { selectedEvent, openEvent, cardAnchor }
}

export const eventDayRoute = (event: any, accountId: string) => {
  const start =
    event.time_zone && !isAllDayEvent(event)
      ? dayjs.tz(event.start, event.time_zone).tz(userTimeZone())
      : dayjs(event.start)
  const day = `${start.year()}/${start.month() + 1}/${start.date()}`
  return {
    path: `/calendar/account/${encodeURIComponent(accountId)}/day/${day}`,
    query: { event: event.id, recurrence: event.recurrence_id || undefined },
  }
}
