<template>
  <div class="py-2" :class="touch ? 'px-4' : 'px-2'">
    <div
      class="flex items-center gap-1.5"
      :class="
        touch
          ? 'mb-3 pl-[calc((100%-0.75rem)/14-0.5rem)] pr-[calc((100%-0.75rem)/14-1.25rem)]'
          : 'mb-1'
      "
    >
      <span class="text-base font-medium leading-5 text-ink-gray-9">{{ monthName }}</span>
      <span class="text-sm leading-5 text-ink-gray-4">{{ viewed.year }}</span>
      <span class="flex-1" />
      <Button
        variant="ghost"
        size="sm"
        icon="lucide-chevron-left"
        :class="touch && '-my-2 !size-10 !rounded-full'"
        @click="page(-1)"
      />
      <Button
        variant="ghost"
        size="sm"
        icon="lucide-chevron-right"
        :class="touch && '-my-2 !size-10 !rounded-full'"
        @click="page(1)"
      />
    </div>
    <div class="grid grid-cols-7 gap-0.5">
      <span
        v-for="letter in weekdays"
        :key="letter"
        class="pb-1 pt-1 text-center text-xs leading-tighter text-ink-gray-4"
      >
        {{ letter }}
      </span>
      <MonthDayCell
        v-for="day in days"
        :key="day.key"
        :day="day"
        :touch
        @select="(picked) => emit('select', picked.date.toDate())"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, inject, ref, watch } from 'vue'

import MonthDayCell from '@/apps/calendar/components/MonthDayCell.vue'
import { useEventDensity } from '@/apps/calendar/composables/useEventDensity'
import { monthDays } from '@/apps/calendar/composables/useMonthGrid'

const dayjs = inject('$dayjs')

const props = defineProps<{
  month: number
  year: number
  calendarColor: (calendar: string) => string
  selected?: Date
  touch?: boolean
}>()

const emit = defineEmits<{ select: [date: Date] }>()

const viewed = ref({ month: props.month, year: props.year })

watch(
  () => [props.month, props.year],
  ([month, year]) => (viewed.value = { month, year }),
)

const page = (months: number) => {
  const date = new Date(viewed.value.year, viewed.value.month + months, 1)
  viewed.value = { month: date.getMonth(), year: date.getFullYear() }
}

const weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

const monthName = computed(() => dayjs().month(viewed.value.month).format('MMMM'))

const selectedKey = computed(() =>
  props.selected ? dayjs(props.selected).format('YYYY-MM-DD') : '',
)

const { events } = useEventDensity(
  () => viewed.value.month,
  () => viewed.value.year,
  (calendar) => props.calendarColor(calendar),
)

const days = monthDays(
  () => viewed.value.month,
  () => viewed.value.year,
  () => events.value,
  () => selectedKey.value,
)
</script>
