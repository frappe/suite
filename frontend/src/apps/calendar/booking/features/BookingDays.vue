<template>
  <div>
    <div class="mb-3 flex items-center gap-1">
      <h2 class="flex-1 text-base-medium text-ink-gray-9">{{ title }}</h2>
      <Button
        variant="ghost"
        icon="lucide-chevron-left"
        :aria-label="__('Previous month')"
        :disabled="!canGoBack"
        @click="emit('page', -1)"
      />
      <Button
        variant="ghost"
        icon="lucide-chevron-right"
        :aria-label="__('Next month')"
        :disabled="!canGoForward"
        @click="emit('page', 1)"
      />
    </div>

    <div class="grid grid-cols-7 gap-1">
      <span
        v-for="weekday in weekdays"
        :key="weekday"
        class="pb-1 text-center text-xs text-ink-gray-5"
        aria-hidden="true"
      >
        {{ weekday }}
      </span>
      <template v-if="loading">
        <Skeleton v-for="index in 35" :key="index" class="h-10 sm:h-9 rounded-4" />
      </template>
      <template v-else>
        <span v-for="index in lead" :key="`lead-${index}`" />
        <template v-for="day in monthDays" :key="day.key">
          <button
            v-if="day.free"
            type="button"
            class="flex h-10 sm:h-9 flex-col items-center justify-center rounded-4 text-sm font-medium"
            :class="chipClass(day.key)"
            :aria-label="day.label"
            :aria-pressed="day.key === selected"
            :aria-current="day.key === today ? 'date' : undefined"
            @click="emit('select', day.key)"
          >
            {{ day.date }}
            <span v-if="day.key === today" class="text-2xs leading-none text-ink-gray-5">
              {{ __('Today') }}
            </span>
          </button>
          <span
            v-else
            class="flex h-10 sm:h-9 flex-col items-center justify-center text-sm text-ink-gray-4"
            :aria-current="day.key === today ? 'date' : undefined"
          >
            {{ day.date }}
          </span>
        </template>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, Skeleton } from 'frappe-ui'
import { computed } from 'vue'

import { dayFirstFormat } from '@/apps/calendar/booking/internal/labels'
import type { Month } from '@/apps/calendar/booking/internal/slotDays'
import { weekStart } from '@/apps/calendar/utils/weekStart'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{
  month: Month
  free: ReadonlySet<string>
  selected?: string
  today: string
  loading?: boolean
  canGoBack: boolean
  canGoForward: boolean
}>()

const emit = defineEmits<{ select: [day: string]; page: [months: -1 | 1] }>()

const utcDate = (key: string) => new Date(`${key}T00:00:00Z`)

const title = computed(() =>
  new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(props.month.year, props.month.month, 1)),
  ),
)

const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' })
const labelFormat = dayFirstFormat({
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})

const weekdays = computed(() =>
  Array.from({ length: 7 }, (_, index) =>
    weekdayFormat.format(new Date(Date.UTC(2023, 0, 1 + weekStart.value + index))),
  ),
)

const lead = computed(() => {
  const firstWeekday = new Date(Date.UTC(props.month.year, props.month.month, 1)).getUTCDay()
  return (firstWeekday - weekStart.value + 7) % 7
})

const describe = (key: string) => ({
  key,
  date: utcDate(key).getUTCDate(),
  label: labelFormat.format(utcDate(key)),
  free: props.free.has(key),
})

const monthDays = computed(() => {
  const { year, month } = props.month
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return Array.from({ length: count }, (_, index) =>
    describe(new Date(Date.UTC(year, month, index + 1)).toISOString().slice(0, 10)),
  )
})

const chipClass = (key: string) =>
  key === props.selected
    ? 'bg-surface-gray-2 text-ink-gray-9 ring-1 ring-inset ring-outline-gray-5'
    : 'text-ink-gray-9 ring-1 ring-inset ring-outline-gray-2 hover:bg-surface-gray-2 active:bg-surface-gray-3'
</script>
