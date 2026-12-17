<template>
  <div class="select-none text-ink-gray-8">
    <div class="flex items-center gap-1 pb-2">
      <span class="flex-1 whitespace-nowrap text-base font-medium">
        {{ shown.format('MMMM YYYY') }}
      </span>
      <div class="-me-2 flex gap-1">
        <Button
          variant="ghost"
          icon="lucide-chevron-left"
          :aria-label="__('Previous month')"
          @click="shown = shown.subtract(1, 'month')"
        />
        <Button
          variant="ghost"
          icon="lucide-chevron-right"
          :aria-label="__('Next month')"
          @click="shown = shown.add(1, 'month')"
        />
      </div>
    </div>
    <div class="grid grid-cols-7 text-center text-xs text-ink-gray-5">
      <span v-for="name in weekdays" :key="name" class="pb-1.5">{{ name }}</span>
    </div>
    <div class="grid grid-cols-7 gap-y-1">
      <button
        v-for="day in cells"
        :key="`${shown.format('YYYY-MM')}-${day.key}`"
        type="button"
        class="flex items-center justify-center text-base tabular-nums transition-colors"
        :class="[touch ? 'aspect-square' : 'h-9', look(day), { 'font-semibold': isToday(day) }]"
        :aria-label="day.date.format('dddd, D MMMM')"
        :aria-current="day.key === today ? 'date' : undefined"
        :aria-pressed="day.key >= range.first && day.key <= range.last"
        :disabled
        @click="emit('pick', day.key)"
      >
        {{ day.date.date() }}
      </button>
    </div>
    <div v-if="before || after" class="flex items-center pt-1">
      <Button
        v-if="before"
        variant="ghost"
        size="sm"
        icon-left="lucide-arrow-left"
        :label="__('Starts {0}', [before.format('D MMM')])"
        class="-ms-2 !text-ink-gray-6"
        @click="shown = before.startOf('month')"
      />
      <Button
        v-if="after"
        variant="ghost"
        size="sm"
        icon-right="lucide-arrow-right"
        :label="__('Ends {0}', [after.format('D MMM')])"
        class="-me-2 ml-auto !text-ink-gray-6"
        @click="shown = after.startOf('month')"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import dayjs from '@/apps/calendar/utils/dayjs'
import type { DayRange } from '@/apps/calendar/utils/dayRange'
import { translate as __ } from '@/platform/translation'

const {
  range,
  touch = false,
  disabled = false,
} = defineProps<{ range: DayRange; touch?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ pick: [day: string] }>()

const today = dayjs().format('YYYY-MM-DD')
const weekdays = Array.from({ length: 7 }, (_, day) => dayjs().day(day).format('ddd'))

const shown = ref(dayjs(range.first).startOf('month'))
watch(
  () => range.first,
  (first) => {
    if (!dayjs(first).isSame(shown.value, 'month')) shown.value = dayjs(first).startOf('month')
  },
)

const before = computed(() => {
  const first = dayjs(range.first)
  return first.isBefore(shown.value, 'day') ? first : null
})
const after = computed(() => {
  const last = dayjs(range.last)
  return last.isAfter(shown.value.endOf('month'), 'day') ? last : null
})

const cells = computed(() => {
  const weeks = Math.ceil((shown.value.day() + shown.value.daysInMonth()) / 7)
  const start = shown.value.subtract(shown.value.day(), 'day')
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const date = start.add(i, 'day')
    return { key: date.format('YYYY-MM-DD'), date }
  })
})

const isEnd = (day: { key: string }) => day.key === range.first || day.key === range.last
const isToday = (day: { key: string }) => day.key === today && !isEnd(day)
const look = (day: (typeof cells.value)[number]) => {
  const outside = !day.date.isSame(shown.value, 'month')
  const first = day.key === range.first
  const last = day.key === range.last
  if (isEnd(day))
    return [
      'bg-surface-gray-10 font-medium text-ink-gray-1',
      first && last ? 'rounded-4' : first ? 'rounded-l-4' : 'rounded-r-4',
    ]
  if (day.key > range.first && day.key < range.last)
    return ['bg-surface-gray-2', outside ? 'text-ink-gray-4' : 'text-ink-gray-8']
  const hover = disabled ? '' : 'hover:bg-surface-gray-2'
  if (outside) return ['rounded-4 text-ink-gray-3', hover]
  return ['rounded-4 text-ink-gray-8', hover]
}
</script>
