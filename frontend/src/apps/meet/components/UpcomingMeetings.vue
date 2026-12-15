<script setup lang="ts">
import { useNow } from '@vueuse/core'
import { Button } from 'frappe-ui'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { api, useQuery } from '@/api'
import { UpcomingEventList, upcomingEventWindow, type UpcomingEventRow } from '@/apps/calendar'
import { userStore as useCalendarUserStore } from '@/apps/calendar/stores/user'
import dayjs from '@/apps/calendar/utils/dayjs'
import { useSession } from '@/platform/session'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

const accountError = ref(false)
const accountReady = ref(false)

interface CalendarEventParticipant {
  email: string
  _name?: string | null
  user_image?: string | null
}

interface CalendarEventLink {
  href?: string | null
}

interface CalendarEvent {
  id: string
  title?: string
  start: string
  time_zone?: string | null
  duration?: string
  show_without_time?: boolean | 0 | 1
  draft?: boolean | 0 | 1
  participants?: CalendarEventParticipant[]
  links?: CalendarEventLink[]
  description?: string | null
}

const isOptionalString = (value: unknown) =>
  value === undefined || value === null || typeof value === 'string'

const isCalendarEventParticipant = (value: unknown): value is CalendarEventParticipant =>
  typeof value === 'object' &&
  value !== null &&
  'email' in value &&
  typeof value.email === 'string' &&
  (!('_name' in value) || isOptionalString(value._name)) &&
  (!('user_image' in value) || isOptionalString(value.user_image))

const isCalendarEventLink = (value: unknown): value is CalendarEventLink =>
  typeof value === 'object' &&
  value !== null &&
  (!('href' in value) || isOptionalString(value.href))

const isCalendarEvent = (value: unknown): value is CalendarEvent =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value &&
  typeof value.id === 'string' &&
  'start' in value &&
  typeof value.start === 'string' &&
  (!('time_zone' in value) || isOptionalString(value.time_zone)) &&
  (!('title' in value) || isOptionalString(value.title)) &&
  (!('duration' in value) || isOptionalString(value.duration)) &&
  (!('show_without_time' in value) ||
    value.show_without_time === undefined ||
    typeof value.show_without_time === 'boolean' ||
    value.show_without_time === 0 ||
    value.show_without_time === 1) &&
  (!('draft' in value) ||
    value.draft === undefined ||
    typeof value.draft === 'boolean' ||
    value.draft === 0 ||
    value.draft === 1) &&
  (!('description' in value) || isOptionalString(value.description)) &&
  (!('participants' in value) ||
    value.participants === undefined ||
    (Array.isArray(value.participants) && value.participants.every(isCalendarEventParticipant))) &&
  (!('links' in value) ||
    value.links === undefined ||
    (Array.isArray(value.links) && value.links.every(isCalendarEventLink)))

const router = useRouter()
const calendarStore = useCalendarUserStore()
const now = useNow({ interval: 30_000 })

const session = useSession()
const eventWindow = computed(() => upcomingEventWindow(now.value))
const fromDate = computed(() => eventWindow.value.from.toISOString())
const toDate = computed(() => eventWindow.value.to.toISOString())
const timeZone = userTimeZone()

const accountId = computed(
  () =>
    calendarStore.accountId ||
    (!accountReady.value && session.user.value?.id && calendarStore.preferredAccountId()),
)

const upcomingEvents = useQuery(api.calendar.events.window, () =>
  accountId.value
    ? {
        account: accountId.value,
        from_date: fromDate.value,
        to_date: toDate.value,
        time_zone: timeZone,
      }
    : false,
)

const eventStart = (event: CalendarEvent) =>
  event.time_zone ? dayjs.tz(event.start, event.time_zone).local() : dayjs(event.start)

const meetings = computed(() => {
  const currentTime = dayjs(now.value)
  const data: unknown = upcomingEvents.data
  const events = Array.isArray(data) ? data.filter(isCalendarEvent) : []
  return events
    .filter((event) => {
      const start = eventStart(event)
      const end = start.add(dayjs.duration(event.duration || 'PT0S'))
      return (
        !event.draft &&
        getMeetingUrl(event) &&
        end.isAfter(currentTime) &&
        start.valueOf() >= eventWindow.value.from.getTime() &&
        start.valueOf() <= eventWindow.value.to.getTime()
      )
    })
    .sort((left, right) => eventStart(left).valueOf() - eventStart(right).valueOf())
    .slice(0, 3)
})

const formatMeetingMonth = (event: CalendarEvent) => eventStart(event).format('MMM')
const formatMeetingDay = (event: CalendarEvent) => eventStart(event).format('D')
const eventParticipants = (event: CalendarEvent) => {
  const participants = new Map<string, { email: string; name: string; image?: string }>()
  for (const participant of event.participants || []) {
    if (!participant.email || participants.has(participant.email)) continue
    participants.set(participant.email, {
      email: participant.email,
      name: participant._name || participant.email,
      image: participant.user_image || undefined,
    })
  }
  return [...participants.values()]
}

const isAllDayEvent = (event: CalendarEvent) => {
  const start = dayjs(event.start)
  const duration = dayjs.duration(event.duration || 'PT0S')
  return (
    event.show_without_time ||
    (start.hour() === 0 &&
      start.minute() === 0 &&
      start.second() === 0 &&
      duration.asDays() >= 1 &&
      duration.asDays() % 1 === 0)
  )
}

const formatMeetingTime = (event: CalendarEvent) => {
  if (isAllDayEvent(event)) return __('All day')

  const start = eventStart(event)
  const end = start.add(dayjs.duration(event.duration || 'PT0S'))
  return `${start.format('h:mm A')} – ${end.format('h:mm A')}`
}

const getMeetingUrl = (event: CalendarEvent) => {
  const link = event.links?.find((item) => getTrustedMeetUrl(item.href))
  if (link?.href) return getTrustedMeetUrl(link.href)
  const match = event.description?.match(
    /https?:\/\/\S+\/meet\/[a-zA-Z0-9-]+|\/meet\/[a-zA-Z0-9-]+/,
  )
  return getTrustedMeetUrl(match?.[0])
}

const getTrustedMeetUrl = (url?: string | null) => {
  if (!url) return ''
  const value = url.replace(/\W+$/, '')

  try {
    const parsed = new URL(value, window.location.origin)
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !parsed.username &&
      !parsed.password &&
      meetingIdFromPath(parsed.pathname)
    )
      return parsed.origin === window.location.origin
        ? parsed.pathname + parsed.search + parsed.hash
        : parsed.href
  } catch {
    return ''
  }

  return ''
}

const meetingIdFromPath = (path: string) =>
  path.match(/^\/meet\/(?!(?:scheduled|recordings)\/?$)([a-z0-9-]+)\/?$/i)?.[1] ?? ''

const joinMeeting = (event: CalendarEvent) => {
  const url = getMeetingUrl(event)
  if (!url || url.startsWith('http')) return
  const meetingId = meetingIdFromPath(new URL(url, window.location.origin).pathname)
  if (!meetingId) return
  router.push({ name: 'meet-meeting', params: { meetingId } })
}

const meetingRows = computed(() =>
  meetings.value.map((event) => ({
    id: event.id,
    title: event.title || __('Scheduled meeting'),
    month: formatMeetingMonth(event),
    day: formatMeetingDay(event),
    time: formatMeetingTime(event),
    actionLabel: __('Join {0}', [event.title || __('Scheduled meeting')]),
    href: getMeetingUrl(event).startsWith('http') ? getMeetingUrl(event) : undefined,
    participants: eventParticipants(event),
  })),
)
const joinRow = (row: UpcomingEventRow) => {
  const event = meetings.value.find((event) => event.id === row.id)
  if (event) joinMeeting(event)
}

const reload = async () => {
  try {
    await calendarStore.loadUser()
    accountReady.value = true
    accountError.value = false
    if (calendarStore.accountId) await upcomingEvents.refetch()
  } catch (error) {
    accountError.value = true
    console.warn('Could not load upcoming calendar meetings:', error)
  }
}

onMounted(reload)

defineExpose({ reload })
</script>

<template>
  <section
    v-if="
      meetings.length ||
      accountError ||
      upcomingEvents.error ||
      upcomingEvents.data ||
      (accountReady && !accountId)
    "
    :aria-label="__('Scheduled meetings')"
  >
    <div class="mb-3 flex h-7 items-center justify-between">
      <h2 class="text-base font-medium text-ink-gray-8">{{ __('Upcoming meetings') }}</h2>
      <Button
        v-if="accountId || accountError"
        variant="ghost"
        :label="__('Open Calendar')"
        icon-right="lucide-chevron-right"
        :route="{ path: '/calendar' }"
      />
    </div>
    <UpcomingEventList
      v-if="meetings.length"
      :events="meetingRows"
      :current-user="session.user.value?.email"
      @select="joinRow"
    />
    <div v-else class="rounded-5 border border-outline-gray-1 px-3 py-8 text-center text-p-sm">
      <div v-if="accountError || upcomingEvents.error" role="alert" class="text-ink-gray-5">
        {{ __('Could not load meetings.') }}
        <Button variant="outline" :label="__('Retry')" @click="reload" />
      </div>
      <p v-else class="font-medium text-ink-gray-8">{{ __('No upcoming meetings') }}</p>
      <p class="mt-1 text-ink-gray-5">
        {{ __('Start an instant meet or use Join with code to open a meeting link.') }}
      </p>
    </div>
  </section>
</template>
