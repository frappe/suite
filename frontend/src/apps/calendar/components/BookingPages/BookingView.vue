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
      <AdaptiveDropdown v-if="!cancelling" :options="menu" :title="booking.booker_name">
        <Button variant="ghost" icon="lucide-ellipsis" :aria-label="__('More')" />
      </AdaptiveDropdown>
    </div>

    <template v-if="cancelling">
      <h3 class="text-ink-gray-9 text-lg-semibold">{{ __('Cancel this booking?') }}</h3>
      <FormControl
        v-model="reason"
        type="textarea"
        :label="__('Reason (optional)')"
        :placeholder="__('Let {0} know why', [booking.booker_name])"
        variant="outline"
        :rows="3"
        :maxlength="1000"
      />
      <p class="text-p-sm text-ink-gray-5">
        {{ __('{0} gets an email saying you cancelled, with this reason.', [booking.booker_name]) }}
      </p>
      <ErrorMessage :message="cancel.error ? failureLine(cancel.error) : undefined" />
      <div class="flex justify-end gap-2">
        <Button variant="outline" :label="__('Keep booking')" @click="cancelling = false" />
        <Button
          theme="red"
          variant="solid"
          :label="__('Cancel booking')"
          :loading="cancel.isPending"
          @click="cancelIt"
        />
      </div>
    </template>
    <template v-else>
      <dl
        class="rounded-7 border-outline-gray-2 divide-outline-gray-1 grid grid-cols-3 divide-x border"
      >
        <div v-for="row in rows" :key="row.label" class="flex min-w-0 flex-col gap-1.5 px-3.5 py-3">
          <dt class="text-ink-gray-5 flex items-center gap-1.5 text-sm">
            <span :class="[row.icon, 'size-3.5 shrink-0']" aria-hidden="true" />
            {{ row.label }}
          </dt>
          <dd
            class="leading-tighter truncate text-base"
            :class="{ 'text-ink-gray-5 line-through': booking.cancelled }"
          >
            {{ row.value }}
          </dd>
        </div>
      </dl>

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
    </template>
  </div>
</template>

<script setup lang="ts">
import { Avatar, Badge, Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref } from 'vue'

import { api, useMutation } from '@/api'
import { lengthLabel, timeLabel } from '@/apps/calendar/booking/internal/labels'
import type { HostedBooking } from '@/apps/calendar/utils/bookingPage'
import { failureLine, toast } from '@/platform/feedback'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

const { booking, page } = defineProps<{ booking: HostedBooking; page: string }>()
const emit = defineEmits<{
  back: []
  cancelled: [booking: HostedBooking]
  mail: []
  show: []
}>()

const canCancel = computed(() => !booking.cancelled && new Date(booking.end).getTime() > Date.now())
const cancelling = ref(false)
const menu = computed(() => [
  {
    group: 'booking',
    hideLabel: true,
    options: [
      { label: __('Send mail'), icon: 'lucide-mail', onClick: () => emit('mail') },
      ...(booking.event_id && !booking.cancelled
        ? [
            {
              label: __('Show in calendar'),
              icon: 'lucide-calendar-search',
              onClick: () => emit('show'),
            },
          ]
        : []),
      ...(canCancel.value
        ? [
            {
              label: __('Cancel booking'),
              icon: 'lucide-calendar-x',
              theme: 'red' as const,
              onClick: () => (cancelling.value = true),
            },
          ]
        : []),
    ],
  },
])
const reason = ref('')
const cancel = useMutation(api.calendar.bookingPages.cancelBooking, { silent: true })
async function cancelIt() {
  const cancelled = await cancel.run({
    page,
    booking: booking.name,
    reason: reason.value.trim() || null,
  })
  cancelling.value = false
  toast.success(__('Booking cancelled'))
  emit('cancelled', cancelled)
}

const zone = userTimeZone()
const rows = computed(() => {
  const start = new Date(booking.start)
  const minutes = (new Date(booking.end).getTime() - start.getTime()) / 60_000
  return [
    {
      label: __('Date'),
      icon: 'lucide-calendar',
      value: new Intl.DateTimeFormat(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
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
