<template>
  <span class="flex min-w-0 flex-1 items-center" :class="roomy ? 'gap-3' : 'gap-2.5'">
    <DateChip :month="chipMonth" :day="chipDay" :color="chipColor" :small="!roomy" />
    <span class="flex min-w-0 flex-1 flex-col gap-1">
      <span class="flex min-w-0 items-center gap-3">
        <span class="flex min-w-0 flex-1 items-center gap-1.5">
          <span class="truncate text-base-semibold text-ink-gray-8">
            <HighlightedText :text="result.title || __('Untitled event')" :term="term" />
          </span>
          <span
            v-if="repeats"
            class="lucide-repeat size-3.5 shrink-0 text-ink-gray-5"
            :aria-label="__('Repeats')"
          />
        </span>
        <span class="shrink-0 text-xs text-ink-gray-5">{{ relative }}</span>
      </span>
      <span v-if="subtitle" class="min-w-0 truncate text-sm text-ink-gray-6">
        <HighlightedText :text="subtitle" :term="term" />
      </span>
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import type { CalendarEvent } from '@/apps/calendar/client/generated'
import DateChip from '@/apps/calendar/components/DateChip.vue'
import { eventColor } from '@/apps/calendar/utils/color'
import { eventStartLocal, formatEventWhen, isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import HighlightedText from '@/components/HighlightedText.vue'

const props = defineProps<{
  result: Pick<
    CalendarEvent,
    | 'title'
    | 'start'
    | 'duration'
    | 'time_zone'
    | 'show_without_time'
    | 'organizer'
    | 'calendars'
    | 'recurrence_rule'
  >
  calendarOptions?: { value: string; color?: string }[]
  roomy?: boolean
  term?: string
}>()

const allDay = computed(() => isAllDayEvent(props.result))
const start = computed(() => eventStartLocal(props.result))

const chipMonth = computed(() => start.value.format('MMM'))
const chipDay = computed(() => start.value.format('D'))

const when = computed(() =>
  formatEventWhen(start.value, props.result.duration, {
    allDay: allDay.value,
    compact: true,
    length: false,
  }),
)

const subtitle = computed(() => [when.value, props.result.organizer].filter(Boolean).join(' · '))

const chipColor = computed(() => {
  const calendar = props.result.calendars?.[0]
  const listed = props.calendarOptions?.find((option) => option.value === calendar?.calendar)
  return eventColor(listed?.color || calendar?.color || undefined)
})

const relative = computed(() => {
  const label = start.value.fromNow()
  return label.charAt(0).toUpperCase() + label.slice(1)
})

const repeats = computed(() => {
  const rule = props.result.recurrence_rule
  if (!rule) return false
  try {
    const parsed = typeof rule === 'string' ? JSON.parse(rule) : rule
    return Object.keys(parsed || {}).length > 0
  } catch {
    return false
  }
})
</script>
