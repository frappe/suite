<template>
  <button
    type="button"
    class="group relative flex items-center justify-center focus:outline-none"
    :class="sizes.cell"
    :aria-label="day.date.format('dddd, D MMMM')"
    :aria-current="day.key === today ? 'date' : undefined"
    :aria-pressed="picked"
    :disabled
  >
    <span v-if="band" class="absolute inset-y-0.5" :class="band" />
    <span
      class="relative flex items-center justify-center rounded-full tabular-nums"
      :class="[
        sizes.disc,
        look,
        'group-focus-visible:ring-2 group-focus-visible:ring-outline-gray-4',
      ]"
    >
      {{ day.date.date() }}
    </span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import dayjs from '@/apps/calendar/utils/dayjs'
import type { MonthCell } from '@/apps/calendar/utils/monthCells'

const {
  day,
  first = '',
  last = '',
  size = 'md',
  disabled = false,
} = defineProps<{
  day: MonthCell
  first?: string
  last?: string
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
}>()

const SIZES = {
  sm: { cell: 'h-7', disc: 'size-6 text-2xs' },
  md: { cell: 'h-9', disc: 'size-8 text-sm' },
  lg: { cell: 'h-11', disc: 'size-10 text-base' },
}
const sizes = computed(() => SIZES[size])

const today = dayjs().format('YYYY-MM-DD')
const end = computed(() => last || first)
const isEnd = computed(() => !!first && (day.key === first || day.key === end.value))
const picked = computed(() => !!first && day.key >= first && day.key <= end.value)

const band = computed(() => {
  if (!picked.value || first === end.value) return ''
  if (day.key === first) return 'start-1/2 -end-px bg-surface-gray-2'
  if (day.key === end.value) return '-start-px end-1/2 bg-surface-gray-2'
  return '-inset-x-px bg-surface-gray-2'
})

const look = computed(() => {
  if (isEnd.value) return 'bg-surface-gray-10 font-medium text-ink-gray-1'
  const ink = day.inMonth ? 'text-ink-gray-8' : 'text-ink-gray-4'
  return [
    ink,
    day.key === today && 'font-semibold',
    !disabled && !picked.value && 'group-hover:bg-surface-gray-2',
  ]
})
</script>
