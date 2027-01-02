<template>
  <div class="flex flex-col gap-4">
    <template v-if="bookings.data">
      <div class="flex items-center gap-3">
        <TabButtons :model-value="tab" :options="tabs" @update:model-value="pickTab" />
        <span class="text-ink-gray-5 ms-auto text-sm">{{ countLabel }}</span>
      </div>
      <div v-if="days.length" class="flex flex-col gap-3">
        <SectionCard
          v-for="day in days"
          :key="day.key"
          icon="lucide-calendar"
          :title="day.heading"
          :muted="day.past"
        >
          <ul class="flex flex-col p-1.5">
            <li v-for="booking in day.bookings" :key="booking.name">
              <button
                type="button"
                class="rounded-5 hover:bg-surface-gray-2 active:bg-surface-gray-3 flex h-10 w-full items-center gap-3 px-2 text-left text-base"
                @click="emit('open', booking)"
              >
                <Avatar size="md" :label="booking.booker_name" />
                <span class="text-ink-gray-8 min-w-0 flex-1 truncate">
                  {{ booking.booker_name }}
                </span>
                <span class="text-ink-gray-6 shrink-0 tabular-nums">
                  {{ timeRange(booking) }}
                </span>
              </button>
            </li>
          </ul>
        </SectionCard>
      </div>

      <div v-else class="flex flex-col items-center gap-3 py-12">
        <p class="text-ink-gray-5 text-base">
          {{ emptyLabel }}
        </p>
        <Button
          v-if="!bookings.data.length"
          variant="subtle"
          icon-left="lucide-pencil"
          :label="__('Edit page')"
          @click="emit('edit')"
        />
      </div>
    </template>
    <p v-else-if="bookings.error" class="text-ink-gray-5 text-base">
      {{ __('Could not load the bookings.') }}
    </p>
    <div v-else class="flex flex-col gap-4">
      <Skeleton class="rounded-4 h-7 w-40" />
      <div v-for="row in 3" :key="row" class="flex items-center gap-3">
        <Skeleton class="size-11 rounded-full" />
        <Skeleton class="rounded-5 h-12 flex-1" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Avatar, Button, Skeleton, TabButtons } from 'frappe-ui'
import { computed } from 'vue'

import { api, useQuery } from '@/api'
import { dayFirstFormat, timeLabel } from '@/apps/calendar/booking/internal/labels'
import SectionCard from '@/apps/calendar/components/SectionCard.vue'
import type { HostedBooking } from '@/apps/calendar/utils/bookingPage'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

const { page } = defineProps<{ page: string }>()
const emit = defineEmits<{ open: [booking: HostedBooking]; edit: [] }>()

const bookings = useQuery(api.calendar.bookingPages.bookings, () => ({ page }))
const zone = userTimeZone()

type Tab = 'upcoming' | 'past' | 'cancelled'
const tab = defineModel<Tab>('tab', { default: 'upcoming' })
const tabs = [
  { label: __('Upcoming'), value: 'upcoming' },
  { label: __('Past'), value: 'past' },
  { label: __('Cancelled'), value: 'cancelled' },
] satisfies { label: string; value: Tab }[]
const pickTab = (value: string | number) => {
  const picked = tabs.find((option) => option.value === value)
  if (picked) tab.value = picked.value
}

const isOver = (booking: HostedBooking) => new Date(booking.end).getTime() < Date.now()

const soonestFirst = (a: HostedBooking, b: HostedBooking) =>
  Date.parse(a.start) - Date.parse(b.start)

const shown = computed(() => {
  const rows = bookings.data ?? []
  if (tab.value !== 'cancelled')
    return rows.filter(
      (booking) => !booking.cancelled && isOver(booking) === (tab.value === 'past'),
    )
  const cancelled = rows.filter((booking) => booking.cancelled)
  return [
    ...cancelled.filter((booking) => !isOver(booking)).sort(soonestFirst),
    ...cancelled.filter(isOver).sort((a, b) => soonestFirst(b, a)),
  ]
})

const emptyLabel = computed(
  () =>
    ({
      upcoming: __('No upcoming bookings.'),
      past: __('No past bookings.'),
      cancelled: __('No cancelled bookings.'),
    })[tab.value],
)

const countLabel = computed(() => {
  const count = shown.value.length
  return count === 1 ? __('1 booking') : __('{0} bookings', [String(count)])
})

const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: zone })
const heading = dayFirstFormat({ weekday: 'long', day: 'numeric', month: 'long', timeZone: zone })

const days = computed(() => {
  const today = dayKey.format(new Date())
  const byDay = new Map<string, HostedBooking[]>()
  for (const booking of shown.value) {
    const key = dayKey.format(new Date(booking.start))
    byDay.set(key, [...(byDay.get(key) ?? []), booking])
  }
  return [...byDay].map(([key, dayBookings]) => {
    const start = new Date(dayBookings[0]!.start)
    return {
      key,
      today: key === today,
      past: tab.value === 'cancelled' && dayBookings.every(isOver),
      heading: (key === today ? __('Today') + ' · ' : '') + heading.format(start),
      bookings: dayBookings,
    }
  })
})

function timeRange(booking: HostedBooking) {
  return `${timeLabel(booking.start, zone)} – ${timeLabel(booking.end, zone)}`
}
</script>
