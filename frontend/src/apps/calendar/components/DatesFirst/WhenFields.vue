<template>
  <!-- Labels above filled fields, the way the time off and leave forms are laid out. -->
  <div class="flex flex-col gap-3 text-ink-gray-8" :class="{ 'border-t pt-3': !touch }">
    <!-- The picked days in words, since the grid stops showing them once they run past the
         month, with the switch that says whether they take times. On a phone the days are in the
         card's heading, so the switch has this row to itself: its label at the start, under
         which the fields' labels line up, and the switch at the end. -->
    <div class="flex items-center gap-3" :class="touch ? 'h-9' : 'h-7'">
      <p v-if="!touch" class="min-w-0 flex-1 truncate text-base font-medium">
        {{ rangeLabel(range) }}
      </p>
      <label
        class="flex items-center text-base text-ink-gray-7"
        :class="touch ? 'h-9 flex-1 gap-3' : 'shrink-0 gap-2'"
      >
        <span :class="{ 'flex-1': touch }">{{ ALL_DAY }}</span>
        <Switch v-model="when.isAllDay" :aria-label="ALL_DAY" />
      </label>
    </div>
    <div v-if="!when.isAllDay" class="grid grid-cols-2 gap-2">
      <div v-for="row in TIME_ROWS" :key="row.key" class="flex flex-col gap-1.5">
        <span class="text-xs text-ink-gray-5">
          {{ dayOf(row.key) ? __('{0}, {1}', [row.label, dayOf(row.key)]) : row.label }}
        </span>
        <!-- On a phone the browser's own time picker, which is made for a thumb. An emptied
             field keeps the time it had: the form always has both times. -->
        <input
          v-if="touch"
          type="time"
          :value="when[row.key]"
          :aria-label="row.label"
          class="h-7 w-full min-w-0 appearance-none rounded-4 border border-transparent bg-surface-gray-2 px-2 text-left text-base tabular-nums text-ink-gray-7 focus:border-outline-gray-3 focus:outline-none focus:ring-0"
          @change="typeTime(row.key, $event)"
        />
        <TimePicker
          v-else
          :model-value="when[row.key]"
          :interval="15"
          format="h:mm A"
          :aria-label="row.label"
          class="[&_[data-slot=chevron]]:text-ink-gray-4"
          @update:model-value="(picked: string) => setTime(row.key, picked)"
        />
      </div>
      <p v-if="endsTooSoon" class="col-span-2 text-p-sm text-ink-red-6">{{ ENDS_TOO_SOON }}</p>
    </div>
    <!-- Every choice says what it is, so the field needs no label, only an icon. frappe-ui sizes
         the value's grid column to its text, so a long repeat is cut off with no ellipsis; a column
         that can shrink lets it truncate. -->
    <FormSelect
      v-model="repeat"
      :options="repeatOptions"
      :aria-label="REPEAT"
      class="[&>.grid]:grid-cols-[minmax(0,1fr)]"
    >
      <template #prefix>
        <span class="lucide-repeat size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
      </template>
      <!-- The menu is as wide as its longest item, and a custom repeat can name every weekday:
           past this width it wraps, so the menu stays narrow and still says it in full. -->
      <template #item-label="{ item }">
        <div class="max-w-64 leading-tighter">{{ item.label }}</div>
      </template>
    </FormSelect>
  </div>
  <EventRepeatSettingsModal
    v-model="showRepeat"
    :start-date="range.first"
    :r-rule="when.recurrence_rule"
    @update-recurrence-rule="(rule: When['recurrence_rule']) => (when.recurrence_rule = rule)"
  />
</template>

<script setup lang="ts">
import { Switch, TimePicker } from 'frappe-ui'
import { computed, ref } from 'vue'

import FormSelect from '@/apps/calendar/components/DatesFirst/FormSelect.vue'
import type { When } from '@/apps/calendar/components/DatesFirst/kinds'
import EventRepeatSettingsModal from '@/apps/calendar/components/Modals/EventRepeatSettingsModal.vue'
import dayjs from '@/apps/calendar/utils/dayjs'
import {
  endsBeforeStart,
  rangeLabel,
  rangeLength,
  type DayRange,
} from '@/apps/calendar/utils/dayRange'
import { getRepeatMessage, type RecurrenceRule } from '@/apps/calendar/utils/format'
import { adjustScheduleEndTime, adjustScheduleStartTime } from '@/apps/calendar/utils/scheduleTime'
import { translate as __ } from '@/platform/translation'

const { range, touch = false } = defineProps<{ range: DayRange; touch?: boolean }>()
const when = defineModel<When>({ required: true })

const ALL_DAY = __('All day')
const REPEAT = __('Repeat')
const ENDS_TOO_SOON = __('It must end after it starts.')
const TIME_ROWS = [
  { key: 'startTime', label: __('Starts') },
  { key: 'endTime', label: __('Ends') },
] as const

// Across several days a time alone does not say when, so each time names its day.
type TimeKey = (typeof TIME_ROWS)[number]['key']
const dayOf = (key: TimeKey) =>
  rangeLength(range) > 1
    ? dayjs(key === 'startTime' ? range.first : range.last).format('D MMM')
    : ''

const showRepeat = ref(false)
const endsTooSoon = computed(() => endsBeforeStart(range, when.value))

const weekday = () => dayjs(range.first).locale('en').format('dd').toLowerCase()
const PRESETS: Record<string, () => RecurrenceRule | Record<string, never>> = {
  none: () => ({}),
  week: () => ({ frequency: 'weekly', interval: 1, byDay: [{ day: weekday() }] }),
  'two-weeks': () => ({ frequency: 'weekly', interval: 2, byDay: [{ day: weekday() }] }),
  month: () => ({ frequency: 'monthly', interval: 1, byMonthDay: [dayjs(range.first).date()] }),
}
const presetOf = (rule: When['recurrence_rule']) =>
  Object.keys(PRESETS).find(
    (name) => JSON.stringify(PRESETS[name]()) === JSON.stringify(rule.frequency ? rule : {}),
  )

// On one day a time moved past the other takes the other with it, an hour apart, so the event
// never ends before it starts. Otherwise the other time stays as it was. Across days the two are
// different days' times, and neither moves the other.
const setTime = (key: TimeKey, picked: string) => {
  if (rangeLength(range) === 1) {
    if (key === 'startTime') when.value.endTime = adjustScheduleEndTime(picked, when.value.endTime)
    else when.value.startTime = adjustScheduleStartTime(when.value.startTime, picked)
  }
  when.value[key] = picked
}
const typeTime = (key: TimeKey, event: Event) => {
  const field = event.target as HTMLInputElement
  if (field.value) setTime(key, field.value)
  else field.value = when.value[key]
}

// A repeat made in the custom dialog shows as what it says, with "Custom…" still under it to
// open the dialog on it again.
const repeat = computed({
  get: () => presetOf(when.value.recurrence_rule) ?? 'custom',
  set: (picked: string) => {
    if (picked === 'custom' || picked === 'edit') showRepeat.value = true
    else when.value.recurrence_rule = PRESETS[picked]()
  },
})
const repeatOptions = computed(() => {
  const rule = when.value.recurrence_rule
  const custom = !!rule.frequency && !presetOf(rule)
  return [
    { label: __('Does not repeat'), value: 'none' },
    { label: __('Every week'), value: 'week' },
    { label: __('Every 2 weeks'), value: 'two-weeks' },
    { label: __('Every month'), value: 'month' },
    ...(custom ? [{ label: getRepeatMessage(rule), value: 'custom' }] : []),
    // Apart from the ready-made repeats, as the alert's own Custom… is: on the phone's sheet a
    // line sets it off.
    { label: __('Custom…'), value: custom ? 'edit' : 'custom', apart: true },
  ]
})
</script>
