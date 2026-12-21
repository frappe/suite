<template>
  <div class="px-2 py-2">
    <div class="mb-3 flex items-center gap-1.5">
      <span class="text-base font-medium text-ink-gray-9">{{ shown.format('MMMM') }}</span>
      <span class="text-sm text-ink-gray-4">{{ shown.format('YYYY') }}</span>
      <span class="flex-1" />
      <Button
        variant="ghost"
        size="sm"
        icon="lucide-chevron-left"
        :aria-label="__('Previous month')"
        @click="shown = shown.subtract(1, 'month')"
      />
      <Button
        variant="ghost"
        size="sm"
        icon="lucide-chevron-right"
        :aria-label="__('Next month')"
        @click="shown = shown.add(1, 'month')"
      />
    </div>
    <div class="grid grid-cols-7 gap-y-0.5">
      <span
        v-for="(letter, index) in weekdays"
        :key="index"
        class="pb-1 text-center text-2xs text-ink-gray-4"
      >
        {{ letter }}
      </span>
      <MonthDay
        v-for="day in days"
        :key="day.key"
        :day
        :first="selectedKey"
        size="sm"
        @click="emit('select', day.date.toDate())"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import MonthDay from '@/apps/calendar/components/MonthDay.vue'
import dayjs from '@/apps/calendar/utils/dayjs'
import { monthCells } from '@/apps/calendar/utils/monthCells'
import { weekdayInitials } from '@/apps/calendar/utils/weekStart'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{ month: number; year: number; selected?: Date }>()
const emit = defineEmits<{ select: [date: Date] }>()

const weekdays = weekdayInitials()

const monthOf = () => dayjs(new Date(props.year, props.month, 1))
const shown = ref(monthOf())
watch(
  () => [props.month, props.year],
  () => (shown.value = monthOf()),
)

const days = computed(() => monthCells(shown.value))
const selectedKey = computed(() =>
  props.selected ? dayjs(props.selected).format('YYYY-MM-DD') : '',
)
</script>
