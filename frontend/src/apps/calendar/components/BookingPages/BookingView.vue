<template>
  <div class="text-ink-gray-8 flex flex-col gap-4">
    <div class="flex items-center gap-3">
      <Button
        variant="ghost"
        icon="lucide-arrow-left"
        :aria-label="__('Back to bookings')"
        @click="emit('back')"
      />
      <Avatar size="xl" :label="booking.booker_name" />
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 class="text-ink-gray-9 leading-tighter truncate text-base font-medium">
          {{ booking.booker_name }}
        </h2>
        <div class="flex min-w-0 items-center gap-0.5">
          <span class="text-ink-gray-5 leading-tighter truncate text-sm">
            {{ booking.booker_email }}
          </span>
          <Button
            variant="ghost"
            size="xs"
            icon="lucide-copy"
            class="!text-ink-gray-5 hover:!text-ink-gray-7 -my-1 shrink-0"
            :aria-label="__('Copy email')"
            @click="copyEmail"
          />
        </div>
      </div>
      <Badge v-if="booking.cancelled" :label="__('Cancelled')" class="shrink-0" />
    </div>

    <BookingCard icon="lucide-calendar-check" :title="__('Booking')">
      <dl class="flex flex-col px-3.5 py-1.5">
        <div v-for="row in rows" :key="row.label" class="flex h-9 items-center gap-3">
          <span :class="[row.icon, 'text-ink-gray-5 size-4 shrink-0']" aria-hidden="true" />
          <dt class="text-ink-gray-7 leading-tighter flex-1 text-base">{{ row.label }}</dt>
          <dd
            class="leading-tighter min-w-0 truncate text-base"
            :class="{ 'text-ink-gray-5 line-through': booking.cancelled }"
          >
            {{ row.value }}
          </dd>
        </div>
      </dl>
    </BookingCard>

    <div v-if="booking.cancel_reason" class="bg-surface-red-1 rounded-7 flex gap-3 px-3.5 py-3">
      <span class="lucide-calendar-x text-ink-red-6 mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div class="flex min-w-0 flex-col gap-1">
        <span class="text-ink-red-6 text-sm">{{ __('Reason for cancelling') }}</span>
        <p class="text-p-base whitespace-pre-line break-words">{{ booking.cancel_reason }}</p>
      </div>
    </div>

    <dl v-if="booking.answers.length" class="flex flex-col gap-4 px-1 pt-1">
      <div v-for="(item, index) in booking.answers" :key="index" class="flex flex-col gap-1">
        <dt class="text-ink-gray-5 text-sm">{{ item.question }}</dt>
        <dd class="text-p-base whitespace-pre-line break-words">{{ item.answer }}</dd>
      </div>
    </dl>
  </div>
</template>

<script setup lang="ts">
import { Avatar, Badge, Button } from 'frappe-ui'
import { computed } from 'vue'

import { lengthLabel, timeLabel } from '@/apps/calendar/booking/internal/labels'
import BookingCard from '@/apps/calendar/components/BookingPages/BookingCard.vue'
import type { HostedBooking } from '@/apps/calendar/utils/bookingPage'
import { toast } from '@/platform/feedback'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

const { booking } = defineProps<{ booking: HostedBooking }>()
const emit = defineEmits<{ back: [] }>()

const zone = userTimeZone()
const rows = computed(() => {
  const start = new Date(booking.start)
  const minutes = (new Date(booking.end).getTime() - start.getTime()) / 60_000
  return [
    {
      label: __('Date'),
      icon: 'lucide-calendar',
      value: new Intl.DateTimeFormat(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: zone,
      }).format(start),
    },
    {
      label: __('Time'),
      icon: 'lucide-clock',
      value: `${timeLabel(booking.start, zone)} – ${timeLabel(booking.end, zone)}`,
    },
    {
      label: __('Length'),
      icon: 'lucide-hourglass',
      value: lengthLabel(minutes),
    },
  ]
})

async function copyEmail() {
  try {
    await navigator.clipboard.writeText(booking.booker_email)
  } catch {
    toast.error(__('Could not copy the email'))
    return
  }
  toast.success(__('Email copied'))
}
</script>
