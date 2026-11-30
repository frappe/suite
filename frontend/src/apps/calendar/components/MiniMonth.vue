<template>
  <!-- The month at a glance, on the sidebar's own type scale: nothing louder
	     than the month's own name, which heads it. A day with something on it
	     wears a dot per calendar, today is circled, and clicking a day takes the calendar there. Paging
	     here only turns this card: the calendar itself moves when a day is
	     picked, and the card follows the calendar whenever that changes month.

	     The days are MonthDayCell, the same cell the phone's month draws, so the
	     two cannot drift apart in how they mark today or how they show a day's
	     load. `relative` on each, so the buttons keep painting over the week
	     band behind their row.

	     No card around it: a bordered white panel on the sidebar's own ground
	     read as something laid on the sidebar rather than part of it, and the
	     rail holds nothing else that is boxed. What is left is the padding, so
	     the grid keeps its distance from the rail's edges and its left edge
	     lands on the section labels under it. -->
  <!-- On a phone the card is the sheet's width, and its side padding is where
	     the dates are held off the edge. Not a fixed-width grid centred in the
	     sheet: that put the dates wherever the centring left them, and no padding
	     could move them — every pixel added was a pixel taken from the slack.
	     Fluid columns and a wider gutter set the edge directly and the spread
	     follows from what is left. In the sidebar the rail sets the width. -->
  <!-- On a phone the month turns by a swipe across the dates, as the calendar under the sheet
	     does, and the arrows give way to Today, which turns the card back to this month. -->
  <div class="py-2" :class="touch ? 'overflow-hidden px-4' : 'px-2'">
    <!-- On a phone the columns are wider than what is in them, so a title on
		     the grid's edge sat left of the first column's letter and the arrows
		     right of the last. Inset to what is drawn: on the left half a column
		     less half a two-digit date (8px, at this size), so the title starts
		     where the widest numeral in the column does; on the right the same,
		     less Today's own 8px padding, so its word ends where the last
		     column's numerals do. A column is
		     a seventh of the width less the six 2px gaps. In the sidebar a column
		     is barely wider than its circle and the edges already agree. -->
    <div
      class="flex items-center gap-1.5"
      :class="
        touch
          ? 'mb-3 pl-[calc((100%-0.75rem)/14-0.5rem)] pr-[calc((100%-0.75rem)/14-1rem)]'
          : 'mb-1'
      "
    >
      <!-- The month is the card's heading and reads as one: a step up the
			     scale, with the year left where it is. Level with the weekday letters
			     and the dates it named nothing — a card whose loudest thing was the
			     circle round today. -->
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
      <!-- On a phone the arrows are 40px circles, as every icon button there
			     is — a thumb needs the target even where the row does not need the
			     height, so `-my-2` gives the row back the 8px either side and leaves
			     the hit area where it was. -->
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
    <!-- The page that moves with the finger: the weekday letters and the dates, the month as one.
         On a phone the months either side are drawn beside it, a gutter's width off, so the next
         one comes in with the finger; out of reach of a tap and a screen reader until it lands. -->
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
  /** The month the calendar shows; the card starts here and resyncs when it changes. */
  month: number
  year: number
  /**
   * Palette colour per calendar id, for the ticks. The events themselves are the
   * card's own — see useEventDensity — since it is paged independently of the
   * calendar and has to know about months the main view never fetched.
   */
  calendarColor: (calendar: string) => string
  /** The day the calendar is on, marked whatever the view. */
  selected?: Date
  /** Drawn for a thumb rather than a pointer: the phone's picker sheet. */
  touch?: boolean
}>()

const emit = defineEmits<{ select: [date: Date] }>()

// The month on the card, which the arrows (a swipe, on a phone) turn without touching the calendar.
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

// The month the title names: mid-swipe, the one a release would turn to.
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

/**
 * The swipe: the month follows the finger with its neighbour beside it, and let go far or fast
 * enough the neighbour slides the rest of the way in and becomes the month on the card. Short of
 * that it settles back. Mostly sideways only (`createSwipeGesture`), so the sheet still drags down.
 */
const SLIDE_MS = 180
/** The room between two months side by side: the card's own padding either side. */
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
/** How far one month stands from the next. */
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
    // The neighbour is where the card's month was: it becomes that month, and the track goes home
    // under it in the same frame, unseen.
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

// The card, the phone's month and the phone's week strip are the same six rows
// of days with the same density on them — only the size they are drawn at
// differs. The day the calendar is on is marked in every view: it is the day
// the view is anchored on, the one paging moves and a tap here replaces, and a
// card that showed it in some views and not others left the reader to work out
// which kind of view they were in before reading the card.
const monthAt = (offset: number) => {
  const date = new Date(viewed.value.year, viewed.value.month + offset, 1)
  return { month: date.getMonth(), year: date.getFullYear() }
}
// The month on the card, and on a phone the ones either side of it, which a swipe brings in.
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
