<template>
  <button
    type="button"
    class="group flex flex-col items-center"
    :class="touch ? 'py-0.5' : 'py-0'"
    :aria-current="day.isSelected ? 'date' : undefined"
    @click="emit('select', day)"
  >
    <span
      class="relative flex items-center justify-center rounded-full pb-1 text-sm"
      :class="[
        touch ? 'size-8' : 'size-7',
        day.isToday
          ? 'bg-surface-gray-10 text-ink-gray-1'
          : day.isSelected
            ? 'bg-surface-gray-4 text-ink-gray-8'
            : day.inMonth
              ? 'text-ink-gray-8 group-hover:bg-surface-gray-3'
              : 'text-ink-gray-4 group-hover:bg-surface-gray-3',
      ]"
    >
      {{ day.date.date() }}
      <span class="absolute inset-x-0 bottom-1 flex h-1 items-center justify-center gap-0.5">
        <template v-if="day.inMonth">
          <span
            v-for="color in day.colors"
            :key="color"
            class="size-1 rounded-full"
            :style="{ backgroundColor: eventColor(color) }"
          />
        </template>
      </span>
    </span>
  </button>
</template>

<script setup lang="ts">
import type { GridDay } from '@/apps/calendar/composables/useMonthGrid'
import { eventColor } from '@/apps/calendar/utils/color'

defineProps<{
  day: GridDay
  touch?: boolean
}>()

const emit = defineEmits<{ select: [day: GridDay] }>()
</script>
