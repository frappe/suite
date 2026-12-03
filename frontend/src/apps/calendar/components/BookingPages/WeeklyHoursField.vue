<template>
  <fieldset class="flex flex-col gap-3">
    <legend class="sr-only">{{ __('Weekly hours') }}</legend>
    <div class="flex flex-col gap-3">
      <WeekdayPills :days="dayChoices" :selected="openDays" @toggle="toggle" />
      <Switch
        v-if="openDays.length > 1"
        v-model="sameHours"
        :label="__('Same hours on all days')"
      />

      <div
        v-if="!perDay"
        class="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_auto] items-center gap-x-1.5 gap-y-2"
      >
        <template v-for="(range, index) in shared" :key="index">
          <FormControl
            v-model="range.start"
            type="time"
            :interval="15"
            format="h:mm A"
            class="w-full"
            :aria-label="__('Start of range {0}', [index + 1])"
          />
          <span class="text-ink-gray-5" aria-hidden="true">–</span>
          <FormControl
            v-model="range.end"
            type="time"
            :interval="15"
            format="h:mm A"
            class="w-full"
            :aria-label="__('End of range {0}', [index + 1])"
          />
          <Button
            variant="ghost"
            icon="lucide-x"
            :disabled="shared.length === 1"
            :aria-label="__('Remove range {0}', [index + 1])"
            @click="shared.splice(index, 1)"
          />
          <Button
            v-if="index === 0"
            variant="ghost"
            icon="lucide-plus"
            :aria-label="__('Add hours')"
            @click="shared.push(nextRange(shared))"
          />
          <span v-else class="size-7" aria-hidden="true" />
        </template>
      </div>

      <div v-else class="flex flex-col gap-4 sm:gap-2">
        <div
          v-for="day in openDays"
          :key="day"
          class="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3"
        >
          <span
            class="text-ink-gray-7 text-sm sm:flex sm:h-7 sm:w-9 sm:shrink-0 sm:items-center sm:text-base"
          >
            <span class="sm:hidden">{{ weekdayLabel(day) }}</span>
            <span class="hidden sm:inline">{{ weekdayShortLabel(day) }}</span>
          </span>
          <div
            class="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_auto] items-center gap-x-1.5 gap-y-2"
          >
            <template v-for="(range, index) in hours[day]" :key="index">
              <FormControl
                v-model="range.start"
                type="time"
                :interval="15"
                format="h:mm A"
                class="w-full"
                :aria-label="__('{0}, start of range {1}', [weekdayLabel(day), index + 1])"
              />
              <span class="text-ink-gray-5" aria-hidden="true">–</span>
              <FormControl
                v-model="range.end"
                type="time"
                :interval="15"
                format="h:mm A"
                class="w-full"
                :aria-label="__('{0}, end of range {1}', [weekdayLabel(day), index + 1])"
              />
              <Button
                variant="ghost"
                icon="lucide-x"
                :aria-label="
                  hours[day].length === 1
                    ? __('Close {0}', [weekdayLabel(day)])
                    : __('Remove range {1} on {0}', [weekdayLabel(day), index + 1])
                "
                @click="hours[day].splice(index, 1)"
              />
              <Button
                v-if="index === 0"
                variant="ghost"
                icon="lucide-plus"
                :aria-label="__('Add hours on {0}', [weekdayLabel(day)])"
                @click="hours[day].push(nextRange(hours[day]))"
              />
              <span v-else class="size-7" aria-hidden="true" />
            </template>
          </div>
        </div>
      </div>
    </div>
    <p v-if="!openDays.length" class="text-p-sm text-ink-gray-5">
      {{ __('No days picked, so nobody can book.') }}
    </p>

    <ErrorMessage :message="error" />
  </fieldset>
</template>

<script setup lang="ts">
import { Button, ErrorMessage, FormControl, Switch } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import WeekdayPills from '@/apps/calendar/components/WeekdayPills.vue'
import {
  weekdayLabel,
  WEEKDAYS,
  weekdayShortLabel,
  type HoursRange,
  type Weekday,
} from '@/apps/calendar/utils/bookingPage'
import { translate as __ } from '@/platform/translation'

const hours = defineModel<Record<Weekday, HoursRange[]>>('hours', { required: true })
defineProps<{ error?: string }>()

const DEFAULT_RANGE: HoursRange = { start: '09:00', end: '17:00' }

const clone = (ranges: readonly HoursRange[]) => ranges.map((range) => ({ ...range }))
const same = (a: readonly HoursRange[], b: readonly HoursRange[]) =>
  a.length === b.length &&
  a.every((range, i) => range.start === b[i]?.start && range.end === b[i]?.end)

const openDays = computed(() => WEEKDAYS.filter((day) => hours.value[day].length))
const dayChoices = WEEKDAYS.map((day) => ({ label: weekdayLabel(day), value: day }))

const firstRanges = () => hours.value[openDays.value[0] ?? 'Monday']
const shared = ref<HoursRange[]>(
  firstRanges().length ? clone(firstRanges()) : [{ ...DEFAULT_RANGE }],
)
const perDay = ref(openDays.value.some((day) => !same(hours.value[day], shared.value)))
const sameHours = computed({
  get: () => !perDay.value,
  set: (value: boolean) => {
    perDay.value = !value
  },
})
watch(
  () => openDays.value.length,
  (count) => {
    if (count < 2) perDay.value = false
  },
)

function toggle(day: Weekday) {
  if (hours.value[day].length) {
    hours.value[day] = []
    return
  }
  const source = perDay.value ? firstRanges() : shared.value
  hours.value[day] = clone(source.length ? source : [DEFAULT_RANGE])
}

watch(
  shared,
  (ranges) => {
    if (perDay.value) return
    for (const day of openDays.value) hours.value[day] = clone(ranges)
  },
  { deep: true },
)

watch(perDay, (different) => {
  if (different) return
  if (openDays.value.length) shared.value = clone(firstRanges())
  if (!shared.value.length) shared.value = [{ ...DEFAULT_RANGE }]
})

function nextRange(ranges: readonly HoursRange[]): HoursRange {
  const last = ranges.at(-1)
  if (!last) return { ...DEFAULT_RANGE }
  const [hour = 0, minute = 0] = last.end.split(':').map(Number)
  if (hour + 1 >= 24) return { start: last.end, end: '00:00' }
  return {
    start: last.end,
    end: `${String(hour + 1).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  }
}
</script>
