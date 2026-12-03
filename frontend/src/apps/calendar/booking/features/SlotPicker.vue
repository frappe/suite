<template>
  <section class="flex flex-1 flex-col gap-8 px-4 py-6 sm:px-6 md:flex-row" :aria-busy="loading">
    <BookingMonth
      class="shrink-0 md:w-72"
      :month
      :free="freeDays"
      :selected="selectedDay"
      :today="today"
      :can-go-back="canGoBack"
      :can-go-forward="canGoForward"
      @select="pickDay"
      @page="turn"
    />

    <div class="flex min-w-0 flex-1 flex-col gap-4">
      <slot name="above" />
      <Combobox
        trigger="button"
        :label="__('Time zone')"
        :model-value="zone"
        :options="zones"
        :placeholder="__('Time zone')"
        @update:model-value="pickZone"
      />

      <div v-if="loading" class="grid grid-cols-2 gap-2 md:grid-cols-1">
        <Skeleton v-for="index in 6" :key="index" class="h-10 rounded-4" />
      </div>

      <div v-else-if="!freeDays.size" class="py-6 text-center">
        <p class="text-base text-ink-gray-7">
          {{ __('No free times in {0}', [monthName]) }}
        </p>
        <Button
          v-if="canGoForward"
          class="mt-3"
          :label="__('Next month')"
          icon-right="lucide-arrow-right"
          @click="turn(1)"
        />
      </div>

      <template v-else-if="selectedDay">
        <h2 class="text-base-medium text-ink-gray-9">{{ dayHeading }}</h2>
        <div
          class="grid grid-cols-2 gap-2 md:grid-cols-1"
          role="group"
          :aria-label="__('Free times')"
        >
          <Button
            v-for="start in daySlots"
            :key="start"
            size="md"
            :variant="start === slot ? 'subtle' : 'outline'"
            :aria-pressed="start === slot"
            :label="timeLabel(start, zone)"
            @click="choose(start)"
          />
        </div>
        <slot />
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Button, Combobox, Skeleton } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import BookingMonth from '@/apps/calendar/booking/features/BookingMonth.vue'
import { timeLabel, zoneOptions } from '@/apps/calendar/booking/internal/labels'
import {
  addMonths,
  dayKey,
  monthOf,
  monthStart,
  slotsByDay,
  type Month,
} from '@/apps/calendar/booking/internal/slotDays'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{ slots?: string[]; bookableUntil?: string }>()
const zone = defineModel<string>('zone', { required: true })
const month = defineModel<Month>('month', { required: true })
const slot = defineModel<string>('slot')
const emit = defineEmits<{ pick: [start: string] }>()

const selectedDay = ref<string>()
const today = computed(() => dayKey(new Date(), zone.value))
const loading = computed(() => !props.slots)

const byDay = computed(() => slotsByDay(props.slots ?? [], zone.value))
const freeDays = computed(() => new Set(loading.value ? [] : byDay.value.keys()))
const daySlots = computed(() => (selectedDay.value ? byDay.value.get(selectedDay.value) : []))

const canGoBack = computed(
  () => monthStart(month.value, zone.value) > monthStart(monthOf(today.value), zone.value),
)
const canGoForward = computed(
  () =>
    !!props.bookableUntil &&
    Date.parse(monthStart(addMonths(month.value, 1), zone.value)) < Date.parse(props.bookableUntil),
)

function turn(months: -1 | 1) {
  month.value = addMonths(month.value, months)
}

function pickDay(day: string) {
  if (day !== selectedDay.value) slot.value = undefined
  selectedDay.value = day
}

function choose(start: string) {
  slot.value = start
  emit('pick', start)
}

function pickZone(next: unknown) {
  if (typeof next !== 'string' || !next) return
  zone.value = next
  if (slot.value) {
    selectedDay.value = dayKey(slot.value, next)
    month.value = monthOf(selectedDay.value)
  }
}

let opened = false
watch(
  freeDays,
  (free) => {
    if (loading.value) return
    const first = !opened
    opened = true
    if (!free.size) {
      if (first && canGoForward.value) turn(1)
      return
    }
    if (selectedDay.value && free.has(selectedDay.value)) return
    if (slot.value && free.has(dayKey(slot.value, zone.value))) {
      selectedDay.value = dayKey(slot.value, zone.value)
      return
    }
    slot.value = undefined
    selectedDay.value = [...free].sort()[0]
  },
  { immediate: true },
)

const zones = computed(() => zoneOptions(zone.value))

const monthName = computed(() =>
  new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(month.value.year, month.value.month, 1)),
  ),
)

const dayHeading = computed(() =>
  selectedDay.value
    ? new Intl.DateTimeFormat(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC',
      }).format(new Date(`${selectedDay.value}T00:00:00Z`))
    : '',
)
</script>
