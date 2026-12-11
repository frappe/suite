import { effectScope, ref, watch } from 'vue'

import { userStore as calendarUserStore } from '@/apps/calendar/stores/user'
import dayjs from '@/apps/calendar/utils/dayjs'
import { userStore } from '@/apps/mail/stores/user'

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
