<template>
  <div class="select-none text-ink-gray-8">
    <div class="mb-3 flex min-h-8 items-center gap-2 px-[calc((100%/7-2.5rem)/2)]">
      <span class="flex min-w-0 flex-1 items-baseline gap-1.5 whitespace-nowrap text-xl">
        <span class="truncate font-semibold text-ink-gray-9">{{ headed.format('MMMM') }}</span>
        <span class="text-ink-gray-4">{{ headed.format('YYYY') }}</span>
      </span>
      <Button
        v-if="jumpTo"
        variant="subtle"
        class="!h-8 shrink-0 !rounded-full"
        :label="jumpTo.label"
        :icon-left="jumpTo.back ? 'lucide-arrow-left' : undefined"
        :icon-right="jumpTo.back === false ? 'lucide-arrow-right' : undefined"
        @click="month = jumpTo.to"
      />
    </div>
    <div class="grid grid-cols-7 py-1 text-center text-xs text-ink-gray-5">
      <span v-for="(letter, index) in weekdays" :key="index">{{ letter }}</span>
    </div>
    <div class="overflow-clip">
      <div
        ref="box"
        class="relative touch-pan-y"
        :style="slideStyle"
        @touchstart="onTouchStart"
        @touchmove="onTouchMove"
        @touchend="onTouchEnd"
        @touchcancel="onTouchCancel"
      >
        <div
          v-for="pane in panes"
          :key="pane.offset"
          class="grid grid-cols-7"
          :class="pane.offset ? 'absolute inset-x-0 top-0' : undefined"
          :style="
            pane.offset
              ? { transform: `translateX(calc(${pane.offset} * (100% + ${MONTH_GUTTER}px)))` }
              : undefined
          "
          :inert="pane.offset !== 0 || undefined"
          :aria-hidden="pane.offset !== 0 || undefined"
        >
          <MonthDay
            v-for="day in pane.days"
            :key="day.key"
            :day
            :first
            :last
            size="lg"
            :disabled
            @click="emit('pick', day.key)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Dayjs } from 'dayjs/esm'
import { Button } from 'frappe-ui'
import { computed, useTemplateRef } from 'vue'

import MonthDay from '@/apps/calendar/components/MonthDay.vue'
import { MONTH_GUTTER, useMonthSwipe } from '@/apps/calendar/composables/useMonthSwipe'
import dayjs from '@/apps/calendar/utils/dayjs'
import { monthCells } from '@/apps/calendar/utils/monthCells'

export interface MonthJump {
  label: string
  to: Dayjs
  back?: boolean
}

const {
  first = '',
  last = '',
  disabled = false,
  jump,
} = defineProps<{
  first?: string
  last?: string
  disabled?: boolean
  jump?: (month: Dayjs) => MonthJump | null
}>()
const month = defineModel<Dayjs>('month', { required: true })
const emit = defineEmits<{ pick: [day: string] }>()

const weekdays = Array.from({ length: 7 }, (_, day) => dayjs().day(day).format('dd').charAt(0))

const box = useTemplateRef<HTMLElement>('box')
const { heading, slideStyle, onTouchStart, onTouchMove, onTouchEnd, onTouchCancel } = useMonthSwipe(
  box,
  (offset) => (month.value = month.value.add(offset, 'month')),
)
const headed = computed(() => month.value.add(heading.value, 'month'))
const jumpTo = computed(() => jump?.(headed.value) ?? null)

const panes = computed(() =>
  [0, -1, 1].map((offset) => ({ offset, days: monthCells(month.value.add(offset, 'month')) })),
)
</script>
