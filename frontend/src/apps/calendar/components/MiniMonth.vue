<template>
  <div class="py-2" :class="touch ? 'overflow-hidden px-4' : 'px-2'">
    <div
      class="flex items-center gap-1.5"
      :class="
        touch
          ? 'mb-3 pl-[calc((100%-0.75rem)/14-0.5rem)] pr-[calc((100%-0.75rem)/14-1rem)]'
          : 'mb-1'
      "
    >
      <span class="text-base font-medium leading-5 text-ink-gray-9">{{ monthName }}</span>
      <span class="text-sm leading-5 text-ink-gray-4">{{ shown.year }}</span>
      <span class="flex-1" />
      <Button
        v-if="touch"
        variant="ghost"
        class="-my-2 !h-10 !rounded-full"
        :label="__('Today')"
        @click="toToday"
      />
      <Button
        v-if="!touch"
        variant="ghost"
        size="sm"
        icon="lucide-chevron-left"
        @click="page(-1)"
      />
      <Button
        v-if="!touch"
        variant="ghost"
        size="sm"
        icon="lucide-chevron-right"
        @click="page(1)"
      />
    </div>
    <div
      ref="dates"
      class="relative"
      :class="touch && 'touch-pan-y'"
      :style="slideStyle"
      @touchstart="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchCancel"
    >
      <div
        v-for="pane in panes"
        :key="pane.offset"
        class="grid grid-cols-7 gap-0.5"
        :class="pane.offset ? 'absolute inset-x-0 top-0' : undefined"
        :style="
          pane.offset
            ? { transform: `translateX(calc(${pane.offset} * (100% + ${GUTTER}px)))` }
            : undefined
        "
        :inert="pane.offset !== 0 || undefined"
        :aria-hidden="pane.offset !== 0 || undefined"
      >
        <span
          v-for="(letter, index) in weekdays"
          :key="index"
          class="pb-1 pt-1 text-center text-xs leading-tighter text-ink-gray-4"
        >
          {{ letter }}
        </span>
        <MonthDayCell
          v-for="day in pane.days"
          :key="day.key"
          :day="day"
          :touch
          @select="(picked) => emit('select', picked.date.toDate())"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, inject, onUnmounted, reactive, ref, useTemplateRef, watch } from 'vue'

import MonthDayCell from '@/apps/calendar/components/MonthDayCell.vue'
import { useEventDensity } from '@/apps/calendar/composables/useEventDensity'
import { monthDays } from '@/apps/calendar/composables/useMonthGrid'
import { createSwipeGesture, dragHeading, type SwipeOffset } from '@/platform/swipe-gesture'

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

const heading = ref<SwipeOffset | 0>(0)
const shown = computed(() => {
  const date = new Date(viewed.value.year, viewed.value.month + heading.value, 1)
  return { month: date.getMonth(), year: date.getFullYear() }
})
const monthName = computed(() => dayjs().month(shown.value.month).format('MMMM'))

const toToday = () => {
  const today = new Date()
  viewed.value = { month: today.getMonth(), year: today.getFullYear() }
}

const SLIDE_MS = 180
const GUTTER = 32
const gesture = createSwipeGesture()
const dates = useTemplateRef<HTMLElement>('dates')
const slide = reactive({ dx: 0, moving: false })
let settle: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(settle))

const slideStyle = computed(() =>
  slide.dx || slide.moving
    ? {
        transform: `translateX(${slide.dx}px)`,
        transition: slide.moving ? `transform ${SLIDE_MS}ms ease-out` : 'none',
      }
    : undefined,
)
const slideTo = (dx: number, then?: () => void) => {
  slide.moving = true
  slide.dx = dx
  clearTimeout(settle)
  settle = setTimeout(() => {
    slide.moving = false
    then?.()
  }, SLIDE_MS)
}
const width = () => dates.value?.clientWidth || window.innerWidth
const pageWidth = () => width() + GUTTER

const onTouchStart = (e: TouchEvent) => {
  const touch = e.touches[0]
  if (slide.moving || !touch) return gesture.cancel()
  gesture.start(touch.screenX, touch.screenY, performance.now(), e.touches.length)
}
const onTouchMove = (e: TouchEvent) => {
  const touch = e.touches[0]
  if (!touch) return
  const { phase, dx } = gesture.move(touch.screenX, touch.screenY, performance.now())
  if (phase !== 'drag') return
  slide.dx = dx
  heading.value = dragHeading(dx, width())
  if (e.cancelable) e.preventDefault()
}
const onTouchEnd = (e: TouchEvent) => {
  const touch = e.changedTouches[0]
  const offset = touch ? gesture.end(touch.screenX, performance.now(), width()) : null
  heading.value = offset ?? 0
  if (offset === null) return slide.dx && slideTo(0)
  slideTo(-offset * pageWidth(), () => {
    heading.value = 0
    page(offset)
    slide.dx = 0
  })
}
const onTouchCancel = () => {
  gesture.cancel()
  heading.value = 0
  if (slide.dx) slideTo(0)
}

const selectedKey = computed(() =>
  props.selected ? dayjs(props.selected).format('YYYY-MM-DD') : '',
)

const monthAt = (offset: number) => {
  const date = new Date(viewed.value.year, viewed.value.month + offset, 1)
  return { month: date.getMonth(), year: date.getFullYear() }
}
const panes = [0, -1, 1].flatMap((offset) => {
  if (offset && !props.touch) return []
  const { events } = useEventDensity(
    () => monthAt(offset).month,
    () => monthAt(offset).year,
    (calendar) => props.calendarColor(calendar),
  )
  const days = monthDays(
    () => monthAt(offset).month,
    () => monthAt(offset).year,
    () => events.value,
    () => selectedKey.value,
  )
  return [reactive({ offset, days })]
})
</script>
