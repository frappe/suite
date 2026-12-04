<template>
  <main class="min-h-full bg-surface-base text-ink-gray-8">
    <BookingProblem
      v-if="state !== 'ready'"
      :missing="state === 'missing'"
      :title="
        state === 'missing'
          ? __('This booking page does not exist')
          : __('Could not load this booking page')
      "
      :message="
        state === 'missing'
          ? __('Check the link, or ask the person who sent it for a new one.')
          : __('Check your connection and try again.')
      "
      @retry="retry"
    />

    <div v-else class="mx-auto w-full max-w-2xl sm:px-5 sm:py-10">
      <div class="flex flex-col sm:rounded-7 sm:border sm:border-outline-gray-2">
        <BookingHeader
          :title="page?.title"
          :host="host"
          :length-minutes="page?.length_minutes ?? 0"
          :when="chosen"
          :description="page?.description"
        />

        <section
          v-if="step === 'done' && booked"
          class="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-12 text-center sm:px-6"
        >
          <div class="rounded-full bg-surface-green-2 p-3 text-ink-green-6">
            <span class="lucide-check size-6" aria-hidden="true" />
          </div>
          <h2 class="text-xl-semibold text-ink-gray-9">{{ __('You are booked') }}</h2>
          <p class="text-base text-ink-gray-8">
            {{ rangeLabel(booked.start, page?.length_minutes ?? 0, booked.time_zone) }}
          </p>
          <p class="max-w-sm text-p-base text-ink-gray-6">
            {{
              __(
                'We emailed the details and an invitation to {0}. To change the time, use the link in that email.',
                [bookerEmail],
              )
            }}
          </p>
        </section>

        <div v-else-if="step === 'details' && page && slot" class="flex-1 px-4 py-6 sm:px-6">
          <BookerForm
            v-model:draft="draft"
            :page
            :start="slot"
            :zone
            @back="step = 'pick'"
            @booked="done"
            @taken="taken"
          />
        </div>

        <SlotPicker
          v-else
          v-model:zone="zone"
          v-model:month="viewed"
          v-model:slot="slot"
          :slots="slots?.slots"
          :bookable-until="slots?.bookable_until"
        >
          <template v-if="slotTaken" #above>
            <Alert
              theme="amber"
              :title="__('That time was just taken')"
              :description="__('Pick another time.')"
            />
          </template>
          <Button
            size="md"
            variant="solid"
            :label="__('Continue')"
            :disabled="!slot"
            @click="step = 'details'"
          />
        </SlotPicker>
      </div>
      <BookingFooter />
    </div>
  </main>
</template>

<script setup lang="ts">
import { Alert, Button } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { api, useQuery } from '@/api'
import BookerForm, {
  type Booked,
  type BookerDraft,
} from '@/apps/calendar/booking/features/BookerForm.vue'
import BookingFooter from '@/apps/calendar/booking/features/BookingFooter.vue'
import BookingHeader from '@/apps/calendar/booking/features/BookingHeader.vue'
import BookingProblem from '@/apps/calendar/booking/features/BookingProblem.vue'
import SlotPicker from '@/apps/calendar/booking/features/SlotPicker.vue'
import { rangeLabel } from '@/apps/calendar/booking/internal/labels'
import { dayKey, monthOf, monthWindow, type Month } from '@/apps/calendar/booking/internal/slotDays'
import { usePageTitle } from '@/platform/page-meta'
import { detectTimezone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const props = defineProps<{ slug: string }>()

const zone = ref(detectTimezone())
const viewed = ref<Month>(monthOf(dayKey(new Date(), zone.value)))
const slot = ref<string>()
const step = ref<'pick' | 'details' | 'done'>('pick')
const slotTaken = ref(false)
const booked = ref<Booked>()
const bookerEmail = ref('')
const draft = ref<BookerDraft>({ step: 'details', name: '', email: '', answers: {}, code: '' })

const pageQuery = useQuery(api.calendar.bookingPages.get, () => ({ slug: props.slug }))
const page = computed(() => pageQuery.data)
const host = computed(() => page.value?.hosts[0])

const slotsQuery = useQuery(api.calendar.bookingPages.slots, () =>
  page.value && step.value !== 'done'
    ? { slug: props.slug, ...monthWindow(viewed.value, zone.value) }
    : false,
)
const slots = computed(() => slotsQuery.data)

const chosen = computed(() => {
  const start = booked.value?.start ?? slot.value
  if (!start || !page.value) return ''
  return rangeLabel(start, page.value.length_minutes, booked.value?.time_zone ?? zone.value)
})

const state = computed(() => {
  const error = (!page.value && pageQuery.error) || (!slots.value && slotsQuery.error)
  if (!error) return 'ready'
  return error instanceof TransportError && error.type === 'DoesNotExistError'
    ? 'missing'
    : 'failed'
})

watch(slot, (value) => {
  if (value) slotTaken.value = false
})

function retry() {
  void (page.value ? slotsQuery.refetch() : pageQuery.refetch())
}

function done(made: Booked, email: string) {
  booked.value = made
  bookerEmail.value = email
  step.value = 'done'
}

function taken() {
  slot.value = undefined
  slotTaken.value = true
  step.value = 'pick'
  void slotsQuery.refetch()
}

usePageTitle(() => page.value?.title ?? __('Book a time'))
</script>
