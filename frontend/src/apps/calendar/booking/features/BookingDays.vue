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
    <div class="grid grid-cols-6 gap-1.5 sm:grid-cols-10">
      <template v-if="loading">
        <Skeleton v-for="index in 20" :key="index" class="h-14 rounded-5" />
      </template>
      <button
        v-for="day in days"
        :key="day.key"
        type="button"
        class="flex h-14 flex-col items-center justify-center gap-0.5 rounded-5 text-base"
        :class="
          day.key === selected
            ? 'bg-surface-gray-2 text-ink-gray-9 ring-1 ring-inset ring-outline-gray-5'
            : 'text-ink-gray-9 ring-1 ring-inset ring-outline-gray-2 hover:bg-surface-gray-2 active:bg-surface-gray-3'
        "
        :aria-label="day.label"
        :aria-pressed="day.key === selected"
        :aria-current="day.key === today ? 'date' : undefined"
        @click="emit('select', day.key)"
      >
        <span class="text-xs" :class="day.key !== selected && 'text-ink-gray-5'">
          {{ day.key === today ? __('Today') : day.weekday }}
        </span>
        <span class="font-medium">{{ day.date }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, Skeleton } from 'frappe-ui'
import { computed } from 'vue'

import type { Month } from '@/apps/calendar/booking/internal/slotDays'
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
const labelFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
})

const days = computed(() =>
  [...props.free].sort().map((key) => ({
    key,
    weekday: weekdayFormat.format(utcDate(key)),
    date: utcDate(key).getUTCDate(),
    label: labelFormat.format(utcDate(key)),
  })),
)
</script>
