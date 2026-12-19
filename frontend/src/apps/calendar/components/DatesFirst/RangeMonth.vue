<template>
  <PhoneMonth
    v-if="touch"
    v-model:month="shown"
    :first="range.first"
    :last="range.last"
    :disabled
    :jump
    @pick="(day) => emit('pick', day)"
  />
  <div v-else class="select-none text-ink-gray-8">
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
    <div class="grid grid-cols-7 py-1 text-center text-xs text-ink-gray-5">
      <span v-for="(letter, index) in weekdays" :key="index">{{ letter }}</span>
    </div>
    <div class="grid grid-cols-7">
      <MonthDay
        v-for="day in days"
        :key="day.key"
        :day
        :first="range.first"
        :last="range.last"
        :disabled
        @click="emit('pick', day.key)"
      />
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
import type { Dayjs } from 'dayjs/esm'
import { Button } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import MonthDay from '@/apps/calendar/components/MonthDay.vue'
import PhoneMonth, { type MonthJump } from '@/apps/calendar/components/PhoneMonth.vue'
import dayjs from '@/apps/calendar/utils/dayjs'
import type { DayRange } from '@/apps/calendar/utils/dayRange'
import { monthCells } from '@/apps/calendar/utils/monthCells'
import { weekdayInitials } from '@/apps/calendar/utils/weekStart'
import { translate as __ } from '@/platform/translation'

const {
  range,
  touch = false,
  disabled = false,
} = defineProps<{ range: DayRange; touch?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ pick: [day: string] }>()

const weekdays = weekdayInitials()

const shown = ref(dayjs(range.first).startOf('month'))
watch(
  () => range.first,
  (first) => {
    if (!dayjs(first).isSame(shown.value, 'month')) shown.value = dayjs(first).startOf('month')
  },
)
const days = computed(() => monthCells(shown.value))

const startBefore = (month: Dayjs) => {
  const first = dayjs(range.first)
  return first.isBefore(month.startOf('month'), 'day') ? first : null
}
const endAfter = (month: Dayjs) => {
  const last = dayjs(range.last)
  return last.isAfter(month.endOf('month'), 'day') ? last : null
}
const before = computed(() => startBefore(shown.value))
const after = computed(() => endAfter(shown.value))

const jump = (month: Dayjs): MonthJump | null => {
  const start = startBefore(month)
  if (start)
    return {
      label: __('Starts {0}', [start.format('D MMM')]),
      to: start.startOf('month'),
      back: true,
    }
  const end = endAfter(month)
  if (end)
    return { label: __('Ends {0}', [end.format('D MMM')]), to: end.startOf('month'), back: false }
  return null
}
</script>
