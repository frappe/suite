<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <PhoneTitleHeader
      :title="titleText"
      menu
      :menu-label="__('{0}, pick a date', [titleText])"
      nav-area="calendar"
      class="shrink-0 border-outline-gray-1"
      :class="{ 'border-b': !isMonth && !isWeek }"
      @menu="isPickerOpen = true"
    >
      <template #title>
        {{ title.label }}
        <span class="text-ink-gray-4">{{ title.year }}</span>
      </template>
      <template #actions>
        <Button
          variant="ghost"
          class="mr-2 !h-10 !rounded-full"
          :label="__('Today')"
          @click="goToToday"
        />
      </template>
    </PhoneTitleHeader>

    <div
      ref="box"
      class="phone-calendar flex min-h-0 flex-1 flex-col overflow-hidden"
      :class="{ 'pb-[calc(4.25rem+env(safe-area-inset-bottom))]': isMonth }"
      @touchstart="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchCancel"
    >
      <div class="relative flex min-h-0 flex-1 flex-col" :style="slideStyle">
        <div
          v-for="offset in shownPanes"
          :key="`${view}:${offset}`"
          :data-pane="offset"
          :data-day-pane="isDay ? dateFor(offset) : undefined"
          class="flex flex-col"
          :class="offset ? 'absolute inset-0' : 'min-h-0 flex-1'"
          :style="offset ? { transform: `translateX(${offset * 100}%)` } : undefined"
          :inert="offset !== 0 || undefined"
          :aria-hidden="offset !== 0 || undefined"
        >
          <span
            v-if="offset"
            aria-hidden="true"
            class="pointer-events-none absolute top-0 z-10 border-outline-gray-2"
            :class="offset > 0 ? 'left-0 border-l' : 'right-0 border-r'"
            :style="{ bottom: `${seamEnds[offset] ?? 0}px` }"
          />
          <Calendar
            :ref="(pane) => setPane(offset, pane)"
            class="min-h-0 flex-1"
            :events="events"
            :config="config"
            :loading="loading"
            :on-click="
              ({ calendarEvent }) => emit('selectEvent', calendarEvent, calendarEvent.fromDate)
            "
            :on-cell-click="(slot) => emit('selectSlot', slot)"
          >
            <template #header />
            <template #event-description="{ calendarEvent, date }">
              {{ eventRowDescription(calendarEvent, calendarDaySpan(calendarEvent, date)) }}
            </template>
            <template #event-suffix="{ calendarEvent }">
              <component
                :is="timeOffIcon(calendarEvent)"
                v-if="timeOffIcon(calendarEvent)"
                class="size-4 shrink-0 text-ink-gray-6"
              />
            </template>
          </Calendar>
        </div>
      </div>
    </div>
    <BottomSheet v-model:open="isPickerOpen">
      <div class="px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <MiniMonth
          :month="pickerMonth.month"
          :year="pickerMonth.year"
          :calendar-color="calendarColor"
          :selected="dayjs(selected).toDate()"
          touch
          @select="(date) => pickDate(dayjs(date).format('YYYY-MM-DD'))"
        />
      </div>
    </BottomSheet>
  </div>
</template>

<script setup lang="ts">
import { BottomSheet, Button } from 'frappe-ui'
import { Calendar, calendarDaySpan } from 'frappe-ui/experimental'
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  shallowReactive,
  useTemplateRef,
  watch,
} from 'vue'

import MiniMonth from '@/apps/calendar/components/MiniMonth.vue'
import { createPressFeedback } from '@/apps/calendar/components/mobile/pressFeedback'
import { timeOffIcon, timeOffIcons } from '@/apps/calendar/components/timeOffIcons'
import dayjs from '@/apps/calendar/utils/dayjs'
import { eventRowDescription } from '@/apps/calendar/utils/eventMeta'
import { weekSpanLabel } from '@/apps/calendar/utils/format'
import { modeForView, viewForMode, type MobileView } from '@/apps/calendar/utils/mobileView'
import { whenIdle } from '@/platform/idle'
import { hidePhoneBarsOnScroll } from '@/platform/phone-chrome'
import PhoneTitleHeader from '@/platform/phone-chrome/PhoneTitleHeader.vue'
import { createSwipeGesture, dragHeading, type SwipeOffset } from '@/platform/swipe-gesture'

const props = defineProps<{
  events: any[]
  selected: string
  view: MobileView
  now: Date
  loading?: boolean
  calendarColor: (calendar: string) => string
}>()

const emit = defineEmits<{
  selectDate: [date: string]
  selectEvent: [event: any, date: string]
  selectSlot: [slot: { date: Date | string; time: string; isFullDay: boolean }]
  selectView: [view: MobileView]
}>()

const isMonth = computed(() => props.view === 'month')
const isWeek = computed(() => props.view === 'week')
const isDay = computed(() => props.view === 'day')

const isPickerOpen = ref(false)
const pickerMonth = ref({ month: 0, year: 0 })

watch(isPickerOpen, (open) => open && (pickerMonth.value = viewedMonth.value))

const pickDate = (date: string) => {
  isPickerOpen.value = false
  emit('selectDate', date)
}

const config = computed(() => {
  const mode = modeForView(props.view)
  return {
    defaultMode: mode,
    disableModes: (['Agenda', 'Day', 'Week', 'Month'] as const).filter((other) => other !== mode),
    enableShortcuts: false,
    isEditMode: false,
    noBorder: true,
    eventIcons: timeOffIcons,
  }
})

type CalendarPane = {
  setCalendarDate: (date: string) => void
  currentMonthYear: string
  currentYear: number
  currentMonth: number
  currentDay: number | null
  activeView: 'Day' | 'Week' | 'Month' | 'Agenda'
}

const panes = shallowReactive(new Map<number, CalendarPane>())
const agenda = computed(() => panes.get(0))
const box = useTemplateRef<HTMLElement>('box')

const neighbours = ref(false)
onMounted(() => whenIdle(() => (neighbours.value = true), 2000))
const shownPanes = computed(() => (neighbours.value ? [0, -1, 1] : [0]))

const setPane = (offset: number, pane: unknown) => {
  if (!pane) return void panes.delete(offset)
  if (panes.get(offset) === pane) return
  // SAFETY: the ref is only ever set on the library's Calendar, whose exposed state this is.
  const calendar = pane as CalendarPane
  panes.set(offset, calendar)
  calendar.setCalendarDate(dateFor(offset))
  void nextTick(markScrollers)
}

watch(
  () => agenda.value?.activeView,
  (mode) => {
    const view = mode && viewForMode(mode)
    if (!view || view === props.view) return
    const { currentYear, currentMonth, currentDay } = agenda.value!
    if (currentDay != null)
      emit(
        'selectDate',
        dayjs(new Date(currentYear, currentMonth, currentDay)).format('YYYY-MM-DD'),
      )
    emit('selectView', view)
  },
  { flush: 'post' },
)

const goToToday = () => {
  emit('selectDate', todayKey.value)
  agenda.value?.setCalendarDate(todayKey.value)
}

const unit = computed(() => (isWeek.value ? 'week' : isDay.value ? 'day' : 'month'))
const dateFor = (offset: number) =>
  dayjs(props.selected).add(offset, unit.value).format('YYYY-MM-DD')
const step = (delta: number) => emit('selectDate', dateFor(delta))

watch(
  [() => props.selected, () => props.view],
  () => {
    for (const [offset, pane] of panes) pane.setCalendarDate(dateFor(offset))
    void nextTick(() => {
      markScrollers()
      if (swapping) {
        swapping = false
        slide.dx = 0
      }
    })
  },
  { flush: 'post' },
)
watch(
  () => props.loading,
  () => void nextTick(markScrollers),
)

const scrollerOf = (offset: number) => {
  const root = box.value?.querySelector<HTMLElement>(`[data-pane="${offset}"]`)
  if (!root) return undefined
  let found: HTMLElement | undefined
  let most = -1
  for (const el of [root, ...root.querySelectorAll<HTMLElement>('[class*="overflow"]')]) {
    if (!/auto|scroll/.test(getComputedStyle(el).overflowY)) continue
    const more = el.scrollHeight - el.clientHeight
    if (more >= most) [found, most] = [el, more]
  }
  return found
}
const markScrollers = () => {
  for (const offset of panes.keys())
    scrollerOf(offset)?.toggleAttribute('data-phone-scroller', !isMonth.value)
}

const todayKey = computed(() => dayjs(props.now).format('YYYY-MM-DD'))

const viewedMonth = computed(() => {
  const day = dayjs(dateFor(heading.value))
  return { month: day.month(), year: day.year() }
})

const title = computed(() => {
  const day = dayjs(dateFor(heading.value))
  if (isWeek.value) return weekSpanLabel(day.startOf('week').toDate(), day.endOf('week').toDate())
  if (isDay.value) return { label: day.format('dddd'), year: day.format('D MMM') }
  return { label: day.format('MMMM'), year: day.format('YYYY') }
})
const titleText = computed(() => `${title.value.label} ${title.value.year ?? ''}`.trim())

hidePhoneBarsOnScroll(box, { within: true, showOn: () => props.view })

const SLIDE_MS = 250
const gesture = createSwipeGesture()
const slide = reactive({ dx: 0, moving: false })
const heading = ref<SwipeOffset | 0>(0)
let swapping = false
let settle: ReturnType<typeof setTimeout> | undefined
onUnmounted(() => clearTimeout(settle))

const slideStyle = computed(() =>
  slide.dx || slide.moving
    ? {
        transform: `translateX(${slide.dx}px)`,
        transition: slide.moving
          ? `transform ${SLIDE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`
          : 'none',
      }
    : undefined,
)

const settleTo = (dx: number, then?: () => void) => {
  slide.moving = true
  slide.dx = dx
  clearTimeout(settle)
  settle = setTimeout(() => {
    slide.moving = false
    then?.()
  }, SLIDE_MS)
}

const alignNeighbours = () => {
  if (props.view === 'agenda') return
  const from = scrollerOf(0)
  if (!from) return
  for (const offset of [-1, 1]) {
    const to = scrollerOf(offset)
    if (to) to.scrollTop = from.scrollTop
  }
}

const seamEnds = reactive<Record<number, number>>({})
const measureSeams = () => {
  for (const offset of [-1, 1]) {
    const pane = box.value?.querySelector<HTMLElement>(`[data-pane="${offset}"]`)
    const list = scrollerOf(offset)
    if (!pane || !list?.hasAttribute('data-phone-scroller')) {
      seamEnds[offset] = 0
      continue
    }
    const room = parseFloat(getComputedStyle(list).paddingBottom) || 0
    const end = list.getBoundingClientRect().top + list.scrollHeight - room - list.scrollTop
    seamEnds[offset] = Math.max(0, pane.getBoundingClientRect().bottom - end)
  }
}

const pressFeedback = createPressFeedback()

const onTouchStart = (e: TouchEvent) => {
  pressFeedback.release()
  if (slide.moving || swapping) return gesture.cancel()
  const touch = e.touches[0]
  if (!touch) return
  gesture.start(touch.screenX, touch.screenY, performance.now(), e.touches.length)
  if (e.touches.length === 1) pressFeedback.press(e.target, touch)
}
const onTouchMove = (e: TouchEvent) => {
  const touch = e.touches[0]
  if (!touch) return
  pressFeedback.move(touch)
  const { phase, dx } = gesture.move(touch.screenX, touch.screenY, performance.now())
  if (phase !== 'drag') return
  if (!slide.dx) {
    alignNeighbours()
    measureSeams()
  }
  slide.dx = dx
  heading.value = dragHeading(dx, box.value?.clientWidth ?? window.innerWidth)
  if (e.cancelable) e.preventDefault()
}
const onTouchEnd = (e: TouchEvent) => {
  pressFeedback.lift()
  const touch = e.changedTouches[0]
  const width = box.value?.clientWidth ?? window.innerWidth
  const offset = touch ? gesture.end(touch.screenX, performance.now(), width) : null
  heading.value = offset ?? 0
  if (offset === null) return slide.dx && settleTo(0)
  if (!panes.has(offset)) return settleTo(0, () => stepTo(offset))
  settleTo(-offset * width, () => {
    swapping = true
    stepTo(offset)
    settle = setTimeout(() => {
      if (!swapping) return
      swapping = false
      slide.dx = 0
    }, SLIDE_MS)
  })
}
const stepTo = (offset: SwipeOffset) => {
  heading.value = 0
  step(offset)
}
const onTouchCancel = () => {
  pressFeedback.release()
  gesture.cancel()
  heading.value = 0
  if (slide.dx) settleTo(0)
}
</script>

<style scoped>
.phone-calendar :deep([data-phone-scroller]) {
  padding-bottom: calc(5rem + env(safe-area-inset-bottom));
}
.phone-calendar :deep([data-time-attr]:not(:has(~ [data-time-attr])) > :first-child),
.phone-calendar :deep([data-phone-scroller] .w-14.shrink-0) {
  border-bottom-width: 1px;
}
/* The month's last week too: the phone's grid has no frame, so it would end open. */
.phone-calendar :deep(.grid-cols-7.border-b:last-child) {
  border-bottom-width: 1px;
}

/*
 * Touch feedback (pressFeedback.ts): a rounded outline just inside the day, or the
 * hour a new event would take, not a ground, so it reads apart from a day off's
 * grey shade (TimeOffGround) and shows over it. It fades as the finger lifts.
 */
.phone-calendar :deep([data-press-band]) {
  position: absolute;
  /* Over the hour rows, which are positioned and would draw their lines across
     it; under the events, which come after it and stack from 1. */
  z-index: 1;
  pointer-events: none;
  transition: opacity 200ms ease-out;
}
.phone-calendar :deep([data-press-band]::after) {
  content: '';
  position: absolute;
  inset: 2px;
  border-radius: 6px;
  box-shadow: inset 0 0 0 1.5px var(--outline-gray-8);
}
.phone-calendar :deep([data-press-band][data-released]) {
  opacity: 0;
}
</style>
