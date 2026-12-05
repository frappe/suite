<template>
  <main class="min-h-full bg-surface-base text-ink-gray-8">
    <BookingProblem
      v-if="state !== 'ready'"
      :missing="state === 'missing'"
      :title="
        state === 'missing'
          ? __('This booking link no longer works')
          : __('Could not load this booking')
      "
      :message="
        state === 'missing'
          ? __('The booking has started, or it was cancelled. For anything else, contact the host.')
          : __('Check your connection and try again.')
      "
      @retry="bookingQuery.refetch()"
    />

    <div v-else class="mx-auto w-full max-w-2xl sm:px-5 sm:py-10">
      <div class="flex flex-col sm:rounded-7 sm:border sm:border-outline-gray-2">
        <BookingHeader
          :title="shown?.title"
          :host="shown?.host"
          :length-minutes="shown?.length_minutes ?? 0"
          :when="when"
          :struck="shown?.cancelled"
        />

        <section
          v-if="step === 'reschedule' && booking && slotsFailed"
          class="flex flex-1 flex-col gap-4 px-4 py-6 sm:px-6"
        >
          <Button
            class="-ms-2 self-start"
            variant="ghost"
            icon-left="lucide-arrow-left"
            :label="__('Back to your booking')"
            @click="step = 'view'"
          />
          <Alert
            theme="red"
            :title="__('Could not load the free times')"
            :description="__('Check your connection and try again.')"
            :primary-action="{ label: __('Try again'), onClick: retrySlots }"
          />
        </section>

        <SlotPicker
          v-else-if="step === 'reschedule' && booking"
          v-model:zone="zone"
          v-model:month="viewed"
          v-model:slot="slot"
          :slots="slots?.slots"
          :bookable-until="bookableUntil"
        >
          <template #above>
            <Button
              class="-ms-2 self-start"
              variant="ghost"
              icon-left="lucide-arrow-left"
              :label="__('Back to your booking')"
              @click="step = 'view'"
            />
            <Alert
              v-if="move.error"
              theme="amber"
              :title="moveProblem"
              :description="__('Pick another time.')"
            />
          </template>
          <Button
            size="md"
            variant="solid"
            :label="__('Move booking')"
            :disabled="!slot"
            :loading="move.isPending"
            @click="moveTo"
          />
        </SlotPicker>

        <section v-else class="flex flex-1 flex-col gap-4 px-4 py-6 sm:px-6">
          <template v-if="!shown">
            <div class="flex items-center gap-3">
              <Skeleton class="size-9 rounded-full" />
              <div class="flex flex-col gap-2">
                <Skeleton class="h-4 w-40 rounded-3" />
                <Skeleton class="h-3.5 w-64 rounded-3" />
              </div>
            </div>
          </template>

          <template v-else-if="shown.cancelled">
            <div class="flex items-start gap-3">
              <span
                class="grid size-7 shrink-0 place-items-center rounded-full bg-surface-gray-2 text-ink-gray-7"
              >
                <span class="lucide-x size-3.5" aria-hidden="true" />
              </span>
              <div class="min-w-0">
                <h2 class="text-lg-semibold text-ink-gray-9">
                  {{ __('Your booking is cancelled') }}
                </h2>
                <p class="text-p-sm text-ink-gray-6">
                  {{
                    __('We let {0} know and emailed you a cancellation.', [shown.host.full_name])
                  }}
                </p>
              </div>
            </div>
          </template>

          <template v-else-if="step === 'cancel'">
            <Button
              class="-ms-2 self-start"
              variant="ghost"
              icon-left="lucide-arrow-left"
              :label="__('Back to your booking')"
              @click="step = 'view'"
            />
            <h2 class="text-xl-semibold text-ink-gray-9">{{ __('Cancel this booking?') }}</h2>
            <FormControl
              v-model="reason"
              type="textarea"
              :label="__('Reason (optional)')"
              :placeholder="__('Let {0} know why', [shown.host.full_name])"
              variant="outline"
              :rows="3"
              :maxlength="1000"
            />
            <ErrorMessage :message="cancel.error ? failureLine(cancel.error) : undefined" />
            <Button
              class="mt-2"
              size="md"
              theme="red"
              variant="solid"
              :label="__('Cancel booking')"
              :loading="cancel.isPending"
              @click="cancelIt"
            />
          </template>

          <template v-else>
            <div class="flex items-start gap-3">
              <span
                class="grid size-7 shrink-0 place-items-center rounded-full bg-surface-green-2 text-ink-green-6"
              >
                <span class="lucide-check size-3.5" aria-hidden="true" />
              </span>
              <div class="min-w-0">
                <h2 class="text-lg-semibold text-ink-gray-9">
                  {{ moved ? __('Your booking moved') : __('You are booked') }}
                </h2>
                <p class="text-p-sm text-ink-gray-6">
                  {{
                    moved
                      ? __('We let {0} know and emailed you the new time.', [shown.host.full_name])
                      : __('We emailed you the details and a calendar invitation.')
                  }}
                </p>
              </div>
            </div>
            <div
              v-if="shown.meet_url"
              class="flex items-center gap-3 rounded-7 border border-outline-gray-2 py-2.5 pe-2.5 ps-3.5"
            >
              <MeetIcon class="size-5 shrink-0 text-[#E54E17]" />
              <div class="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                <span class="text-base font-medium leading-tighter">{{
                  __('Meet video call')
                }}</span>
                <button
                  type="button"
                  class="max-w-full truncate text-sm leading-tighter text-ink-gray-5 hover:text-ink-gray-7"
                  dir="ltr"
                  :title="__('Copy link')"
                  @click="copyMeetLink"
                >
                  {{ meetShortUrl }}
                </button>
              </div>
              <Button variant="solid" :label="__('Join')" :href="shown.meet_url" />
            </div>
            <p v-if="closedLine" class="text-p-base text-ink-gray-6">{{ closedLine }}</p>
            <div v-if="shown.can_move || shown.can_cancel" class="-ms-2 flex flex-wrap gap-1">
              <Button
                v-if="shown.can_move"
                variant="ghost"
                icon-left="lucide-calendar-clock"
                :label="__('Pick another time')"
                @click="step = 'reschedule'"
              />
              <Button
                v-if="shown.can_cancel"
                variant="ghost"
                icon-left="lucide-calendar-x"
                :label="__('Cancel booking')"
                @click="step = 'cancel'"
              />
            </div>
          </template>
        </section>
      </div>
      <BookingFooter />
    </div>
  </main>
</template>

<script setup lang="ts">
import { Alert, Button, ErrorMessage, FormControl, Skeleton } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { api, useMutation, useQuery, type OutputOf } from '@/api'
import BookingFooter from '@/apps/calendar/booking/features/BookingFooter.vue'
import BookingHeader from '@/apps/calendar/booking/features/BookingHeader.vue'
import BookingProblem from '@/apps/calendar/booking/features/BookingProblem.vue'
import SlotPicker from '@/apps/calendar/booking/features/SlotPicker.vue'
import { rangeLabel, zoneName } from '@/apps/calendar/booking/internal/labels'
import { dayKey, monthOf, monthWindow, type Month } from '@/apps/calendar/booking/internal/slotDays'
import { MeetIcon } from '@/apps/meet'
import { failureLine, toast } from '@/platform/feedback'
import { usePageTitle } from '@/platform/page-meta'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

type Details = OutputOf<typeof api.calendar.bookings.get>

const props = defineProps<{ slug: string; token: string; action?: string }>()

const bookingQuery = useQuery(api.calendar.bookings.get, () => ({ token: props.token }))
const booking = computed(() => bookingQuery.data)
const changed = ref<Details>()
const shown = computed(() => changed.value ?? booking.value)

const meetShortUrl = computed(() => {
  if (!shown.value?.meet_url) return ''
  const link = new URL(shown.value.meet_url, window.location.origin)
  const path = link.pathname.replace(/^\//, '')
  return link.origin === window.location.origin ? path : `${link.host}/${path}`
})

async function copyMeetLink() {
  if (!shown.value?.meet_url) return
  try {
    await navigator.clipboard.writeText(new URL(shown.value.meet_url, window.location.origin).href)
  } catch {
    toast.error(__('Could not copy the link'))
    return
  }
  toast.success(__('Link copied'))
}
const moved = ref(false)

const step = ref<'view' | 'reschedule' | 'cancel'>('view')
const zone = ref('UTC')
const viewed = ref<Month>(monthOf(dayKey(new Date(), 'UTC')))
const slot = ref<string>()
const reason = ref('')

watch(
  booking,
  (loaded, before) => {
    if (!loaded || before) return
    zone.value = loaded.time_zone
    viewed.value = monthOf(dayKey(loaded.start, loaded.time_zone))
    if (loaded.can_move && props.action === 'reschedule') step.value = 'reschedule'
    if (loaded.can_cancel && props.action === 'cancel') step.value = 'cancel'
  },
  { immediate: true },
)

const slotsQuery = useQuery(api.calendar.bookings.slots, () =>
  step.value === 'reschedule'
    ? { token: props.token, ...monthWindow(viewed.value, zone.value) }
    : false,
)
const slots = computed(() => slotsQuery.data)
const slotsFailed = computed(() => !slots.value && !!slotsQuery.error)

async function retrySlots() {
  try {
    await slotsQuery.refetch()
  } catch {
    return
  }
}
const bookableUntil = computed(() => slots.value?.bookable_until)

const move = useMutation(api.calendar.bookings.move, { silent: true })
const cancel = useMutation(api.calendar.bookings.cancel, { silent: true })

const moveProblem = computed(() =>
  move.error instanceof TransportError && move.error.type === 'BookingSlotTaken'
    ? __('That time was just taken')
    : move.error
      ? failureLine(move.error)
      : '',
)

const when = computed(() => {
  if (!shown.value) return ''
  const range = rangeLabel(shown.value.start, shown.value.length_minutes, zone.value)
  return `${range} (${zoneName(zone.value)})`
})

const closedLine = computed(() => {
  const details = shown.value
  if (!details?.closed) return ''
  const host = details.host.full_name
  const contact = details.host_email
    ? __('Contact {0} at {1}.', [host, details.host_email])
    : __('Contact {0}.', [host])
  return {
    too_late: `${__('It is too late to change this booking here.')} ${contact}`,
    page_off: `${__('This booking can no longer be moved here, but you can still cancel it.')} ${contact}`,
    host_unavailable: `${__('{0} is not taking changes to bookings here right now.', [host])} ${contact}`,
  }[details.closed]
})

const state = computed(() => {
  const error = !booking.value && bookingQuery.error
  if (!error) return 'ready'
  return error instanceof TransportError && error.type === 'DoesNotExistError'
    ? 'missing'
    : 'failed'
})

async function moveTo() {
  if (!slot.value) return
  try {
    changed.value = await move.run({ token: props.token, start: slot.value })
    moved.value = true
    slot.value = undefined
    step.value = 'view'
  } catch {
    void slotsQuery.refetch()
  }
}

async function cancelIt() {
  try {
    changed.value = await cancel.run({ token: props.token, reason: reason.value.trim() || null })
    step.value = 'view'
  } catch {
    return
  }
}

usePageTitle(() => shown.value?.title ?? __('Your booking'))
</script>
