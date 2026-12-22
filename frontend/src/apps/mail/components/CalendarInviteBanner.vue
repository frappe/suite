<template>
  <div
    v-if="invite"
    class="border-outline-gray-2 bg-surface-base mb-3 flex flex-col gap-3 rounded-4 border px-4 py-3 sm:flex-row sm:items-center"
  >
    <component
      :is="canViewEvent ? 'button' : 'div'"
      :type="canViewEvent ? 'button' : undefined"
      class="flex min-w-0 max-w-full items-center gap-3.5 self-start text-left sm:self-center"
      @click="openEventDetail"
    >
      <div class="flex shrink-0 items-center gap-1.5">
        <template v-for="(chip, index) in chips" :key="index">
          <span
            v-if="index"
            class="lucide-arrow-right text-ink-gray-4 size-3 shrink-0 stroke-1.5"
            aria-hidden="true"
          />
          <DateChip :month="chip.month" :day="chip.day" />
        </template>
      </div>
      <div class="min-w-0 flex-1">
        <span class="text-ink-gray-8 text-base-medium line-clamp-2 sm:line-clamp-1">
          {{ invite.event.title || __('Untitled event') }}
        </span>
        <span v-if="whenLabel" class="text-ink-gray-5 mt-0.5 block truncate text-sm">
          {{ whenLabel }}
        </span>
        <span v-if="locationLabel" class="text-ink-gray-5 block truncate text-sm">
          {{ locationLabel }}
        </span>
      </div>
    </component>
    <div class="flex shrink-0 items-center justify-end sm:ml-auto">
      <Button
        v-if="!invite.exists"
        class="max-sm:w-full"
        :class="PHONE_ACTION"
        :label="__('Add to Calendar')"
        :loading="addInvite.isPending"
        @click="addInviteSubmit()"
      />
      <TabButtons
        v-else-if="invite.participant"
        class="max-sm:w-full max-sm:[&>div>[data-slot=tab-button]]:flex-1 max-sm:[&>div]:w-full max-sm:[&_[data-slot=tab-button]>span]:w-full"
        :class="PHONE_ACTION_TABS"
        :options="RSVP_OPTIONS"
        :model-value="selectedResponse"
        @update:model-value="handleRsvp"
      />
      <Button
        v-else
        class="max-sm:w-full"
        :class="PHONE_ACTION"
        variant="outline"
        :label="__('View in Calendar')"
        @click="viewInCalendar"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, TabButtons } from 'frappe-ui'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api, useMutation, useQuery, type OutputOf } from '@/api'
import DateChip from '@/apps/calendar/components/DateChip.vue'
import dayjs from '@/apps/calendar/utils/dayjs'
import {
  eventLastDay,
  eventRoute,
  formatEventWhen,
  isAllDayEvent,
} from '@/apps/calendar/utils/eventTime'
import { useUpcomingEvents } from '@/apps/mail/composables/useUpcomingEvents'
import type { Attachment } from '@/apps/mail/types'
import { raiseToast } from '@/apps/mail/utils'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { PHONE_ACTION, PHONE_ACTION_TABS } from '@/platform/phone-width'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

type InviteDetails = NonNullable<OutputOf<typeof api.calendar.invites.get>>
const { attachment, account } = defineProps<{
  attachment: Attachment
  account: string
}>()
const router = useRouter()
const { isMobile } = useScreenSize()
const { selectedEvent, openEvent } = useUpcomingEvents()
const details = useQuery(api.calendar.invites.get, () => ({
  account,
  blob_id: attachment.blob_id,
}))
const confirmed = ref<{
  account: string
  blob: string
  value: InviteDetails
}>()
watch(
  () => details.data,
  (data) => {
    if (data?.exists) confirmed.value = undefined
  },
)
const currentDetails = computed(() =>
  confirmed.value?.account === account && confirmed.value.blob === attachment.blob_id
    ? confirmed.value.value
    : details.data,
)

const invite = computed<InviteDetails | null>(() => {
  const data = currentDetails.value
  if (!data?.event) return null
  if (data.method && !['request', 'publish'].includes(data.method)) return null
  return data
})

const isAllDay = computed(() => !!invite.value?.event && isAllDayEvent(invite.value.event))
const start = computed(() => {
  const event = invite.value?.event
  if (!event?.start) return null
  if (isAllDay.value) return dayjs(event.start)
  if (!event.time_zone) return dayjs(event.start)
  return dayjs.tz(event.start, event.time_zone).tz(userTimeZone())
})

const chips = computed(() => {
  if (!start.value) return []
  const duration = invite.value?.event.duration
  const last = eventLastDay(start.value, duration, isAllDay.value)
  return [start.value, ...(last ? [last] : [])].map((day) => ({
    month: day.format('MMM'),
    day: day.format('D'),
  }))
})
const whenLabel = computed(() =>
  start.value
    ? formatEventWhen(start.value, invite.value?.event.duration, {
        allDay: isAllDay.value,
        compact: true,
      })
    : '',
)
const isLink = (name: string) => /^https?:\/\//i.test(name.trim())
const locationLabel = computed(() =>
  (invite.value?.event.locations || [])
    .map((location) => String(location._name ?? ''))
    .filter((name) => name && !isLink(name))
    .join(', '),
)
const addInvite = useMutation(api.calendar.invites.add)
async function addInviteSubmit() {
  const input = {
    account,
    blob_id: attachment.blob_id,
  }
  const event = await addInvite.run(input)
  const before = currentDetails.value
  if (before)
    confirmed.value = {
      account: input.account,
      blob: input.blob_id,
      value: {
        ...before,
        exists: true,
        event,
      },
    }
  raiseToast(__('Event added to your calendar'))
}

const RSVP_OPTIONS = [
  {
    label: __('Yes'),
    value: 'ACCEPTED',
  },
  {
    label: __('Maybe'),
    value: 'TENTATIVE',
  },
  {
    label: __('No'),
    value: 'DECLINED',
  },
]
const currentResponse = computed(() => invite.value?.participant?.status || '')
const pendingResponse = ref('')
const rsvp = useMutation(api.calendar.invites.respond)
async function respond(response: 'accepted' | 'tentative' | 'declined') {
  const input = {
    account,
    blob_id: attachment.blob_id,
    response,
  }
  const event = await rsvp.run(input)
  const before = currentDetails.value
  if (before)
    confirmed.value = {
      account: input.account,
      blob: input.blob_id,
      value: {
        ...before,
        exists: true,
        event,
        participant: before.participant
          ? {
              ...before.participant,
              status: response.toUpperCase(),
            }
          : null,
      },
    }
  raiseToast(__('Response sent'))
  if (isOpen.value) openEvent(event)
}

const selectedResponse = computed(() =>
  rsvp.isPending ? pendingResponse.value : currentResponse.value,
)
const handleRsvp = (response?: string | number) => {
  if (typeof response !== 'string' || rsvp.isPending || response === currentResponse.value) return
  pendingResponse.value = response
  const value = response.toLowerCase()
  if (value === 'accepted' || value === 'tentative' || value === 'declined') return respond(value)
}

const canViewEvent = computed(() => !!invite.value?.exists && !!invite.value.event.id)
const viewInCalendar = () => {
  const event = invite.value?.event
  if (canViewEvent.value && event) router.push(eventRoute(event, account))
}

const isOpen = computed(
  () => !!selectedEvent.value && selectedEvent.value.id === invite.value?.event.id,
)

const openEventDetail = (e: MouseEvent) => {
  const event = invite.value?.event
  if (!canViewEvent.value || !event) return
  if (isMobile.value) router.push(eventRoute(event, account))
  else if (isOpen.value) selectedEvent.value = null
  else if (e.currentTarget instanceof Element)
    openEvent(
      { ...event, event_id: event.id },
      {
        anchor: {
          element: e.currentTarget,
          side: 'bottom',
        },
      },
    )
}
</script>
