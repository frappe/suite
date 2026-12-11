import { useNow } from '@vueuse/core'
import { defineAsyncComponent, getCurrentInstance, watch } from 'vue'
import { useRoute, useRouter, type Router } from 'vue-router'

import { api, useQuery } from '@/api'
import CalendarIcon from '@/apps/calendar/AreaIcon.vue'
import { openEventFormPage, viewInCalendar } from '@/apps/calendar/composables/eventFormHandoff'
import { calendarPaletteSearch } from '@/apps/calendar/paletteSearch'
import { showEventReminder, type EventReminder } from '@/apps/calendar/reminders'
import type { CreatedEvent, NewEventDraft } from '@/apps/calendar/utils/newEventDraft'
import type { AreaDefinition } from '@/platform/contracts'
import { presentDialog } from '@/platform/dialog-host'
import { useScreenSize } from '@/platform/phone-width'
import { realtime, type Realtime } from '@/platform/realtime'
import { hasCapabilities, useSession, type Session } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

export { default as ParticipantSelector } from './components/ParticipantSelector.vue'
export { userStore as useCalendarUserStore } from './stores/user'
export { default as calendarDayjs } from './utils/dayjs'
export {
  adjustScheduleEndTime,
  adjustScheduleStartTime,
  defaultScheduleWindow,
} from './utils/scheduleTime'

export type { CalendarEvent } from '@/apps/calendar/client/events'
export { upcomingEventWindow } from './upcomingWindow'
export type { CreatedEvent, NewEventDraft } from '@/apps/calendar/utils/newEventDraft'

export { useUpcomingEvents } from '@/apps/calendar/client/useUpcomingEvents'
export { default as UpcomingEventList } from '@/apps/calendar/components/UpcomingEventList.vue'
export type { UpcomingEventRow } from '@/apps/calendar/components/upcomingEventRow'

export const calendarArea: AreaDefinition = {
  id: 'calendar',
  label: () => __('Calendar'),
  icon: CalendarIcon,
  to: '/calendar',
  skeleton: { sidebarTitle: () => __('Calendar'), pane: 'calendar' },
  requires: ['jmap'],
  badgeNoun: () => __('upcoming'),
  phonePlacement: 'account',
  menuIcon: 'lucide-calendar',
  installable: true,
  phoneNav: defineAsyncComponent(
    () => import('@/apps/calendar/components/mobile/CalendarTabBar.vue'),
  ),
  loadRoutes: () => import('@/apps/calendar/routes'),
  paletteSearch: calendarPaletteSearch,
}

export function useNewEventDialog(): (draft: NewEventDraft) => Promise<CreatedEvent | undefined> {
  const context = getCurrentInstance()?.appContext
  if (!context) throw new Error('useNewEventDialog() must be called in a component setup')
  const route = useRoute()
  const router = useRouter()
  const { isMobile } = useScreenSize()
  return (draft) =>
    isMobile.value
      ? openNewEventPage(router, draft)
      : presentDialog<CreatedEvent>(
          context,
          () => import('@/apps/calendar/components/NewEventDialog.vue'),
          { draft, from: route.fullPath },
          'saved',
        )
}

// On the phone the form is a page of its own, and Back returns to where it was asked from.
const openNewEventPage = (router: Router, draft: NewEventDraft) =>
  new Promise<CreatedEvent | undefined>((resolve) => {
    void openEventFormPage(router, {
      start: { day: new Date(), kind: 'event', draft },
      askBeforeLeaving: true,
      createdAction: viewInCalendar(router),
      onDone: resolve,
    }).then((failure) => {
      if (failure) resolve(undefined)
    })
  })

const SUMMARY_STEP_MS = 5 * 60_000

export function useUpcomingSummary(enabled: () => boolean = () => true) {
  const now = useNow({ interval: SUMMARY_STEP_MS })
  return useQuery(api.calendar.events.upcoming, () => {
    if (!enabled()) return false
    const from = new Date(Math.floor(now.value.getTime() / SUMMARY_STEP_MS) * SUMMARY_STEP_MS)
    const to = new Date(from)
    to.setHours(23, 59, 59, 999)
    return { from: from.toISOString(), to: to.toISOString() }
  })
}

export interface EventReminderOptions {
  open: (path: string) => void
  session?: Session
  connection?: Pick<Realtime, 'subscribe'>
}

const EVENT_REMINDER_DUPLICATE_WINDOW_MS = 15_000

export function installEventReminders({
  open,
  session = useSession(),
  connection = realtime,
}: EventReminderOptions): () => void {
  let stopListening: (() => void) | undefined
  const stopWatching = watch(
    () =>
      session.status.value === 'authenticated' && hasCapabilities(calendarArea.requires, session),
    (hasCalendar) => {
      stopListening?.()
      const recentReminders = new Map<string, number>()
      stopListening = hasCalendar
        ? connection.subscribe<EventReminder>('calendar_alert', (reminder) => {
            const now = Date.now()
            for (const [key, expiresAt] of recentReminders) {
              if (expiresAt <= now) recentReminders.delete(key)
            }
            const key = JSON.stringify([reminder.path, reminder.title, reminder.body])
            if (recentReminders.has(key)) return
            recentReminders.set(key, now + EVENT_REMINDER_DUPLICATE_WINDOW_MS)
            void showEventReminder(reminder, open)
          })
        : undefined
    },
    { immediate: true },
  )
  return () => {
    stopWatching()
    stopListening?.()
  }
}

export { calendarSettings } from '@/apps/calendar/settings'

export const loadBookingPage = () => import('@/apps/calendar/booking/pages/BookingPage.vue')
export const loadBookingManagePage = () =>
  import('@/apps/calendar/booking/pages/BookingManagePage.vue')
