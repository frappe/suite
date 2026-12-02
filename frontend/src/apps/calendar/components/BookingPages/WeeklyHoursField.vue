<template>
  <fieldset class="flex flex-col gap-1.5">
    <legend class="text-ink-gray-5 mb-1.5 text-xs">{{ __('Weekly hours') }}</legend>
    <div class="divide-outline-gray-1 divide-y">
      <div
        v-for="day in WEEKDAYS"
        :key="day"
        class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 py-2 sm:grid-cols-[7rem_minmax(0,1fr)_auto]"
      >
        <span class="text-ink-gray-8 pt-1.5 text-base">{{ weekdayLabel(day) }}</span>
        <div
          class="col-span-2 row-start-2 flex flex-col gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1"
        >
          <p v-if="!hours[day].length" class="text-p-base text-ink-gray-5 sm:pt-1.5">
            {{ __('Unavailable') }}
          </p>
          <div v-for="(range, index) in hours[day]" :key="index" class="flex items-center gap-2">
            <TextInput
              v-model="range.start"
              type="time"
              class="w-32"
              variant="outline"
              :aria-label="__('{0}, start of range {1}', [weekdayLabel(day), index + 1])"
            />
            <span class="text-ink-gray-5" aria-hidden="true">–</span>
            <TextInput
              v-model="range.end"
              type="time"
              class="w-32"
              variant="outline"
              :aria-label="__('{0}, end of range {1}', [weekdayLabel(day), index + 1])"
            />
            <Button
              variant="ghost"
              icon="lucide-x"
              :aria-label="__('Remove range {1} on {0}', [weekdayLabel(day), index + 1])"
              @click="hours[day].splice(index, 1)"
            />
          </div>
        </div>
        <Button
          class="col-start-2 row-start-1 sm:col-start-3"
          variant="ghost"
          icon="lucide-plus"
          :aria-label="__('Add hours on {0}', [weekdayLabel(day)])"
          @click="hours[day].push(nextRange(hours[day]))"
        />
      </div>
    </div>
    <ErrorMessage :message="error" />
  </fieldset>
</template>

<script setup lang="ts">
import { Button, ErrorMessage, TextInput } from 'frappe-ui'

import {
  weekdayLabel,
  WEEKDAYS,
  type HoursRange,
  type Weekday,
} from '@/apps/calendar/utils/bookingPage'
import { translate as __ } from '@/platform/translation'

const hours = defineModel<Record<Weekday, HoursRange[]>>('hours', { required: true })
defineProps<{ error?: string }>()

function nextRange(ranges: readonly HoursRange[]): HoursRange {
  const last = ranges.at(-1)
  if (!last) return { start: '09:00', end: '17:00' }
  const [hour = 0, minute = 0] = last.end.split(':').map(Number)
  if (hour + 1 >= 24) return { start: last.end, end: '00:00' }
  return {
    start: last.end,
    end: `${String(hour + 1).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  }
}
</script>
