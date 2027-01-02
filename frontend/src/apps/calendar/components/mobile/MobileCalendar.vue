<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <PhoneTitleHeader
      :title="titleText"
      menu
      :menu-label="__('{0}, pick a date', [titleText])"
      nav-area="calendar"
      class="shrink-0 border-outline-gray-1"
      :class="{ 'border-b': !isMonth && !isWeek && !isDay }"
      @menu="isPickerOpen = true"
    >
      <template #title>
        {{ title.label }}
        <span class="text-ink-gray-4">{{ title.year }}</span>
      </template>
      <template #actions>
        <Button
          v-if="!showsToday"
          variant="subtle"
          class="mr-2 !h-8 !rounded-full"
          :label="__('Today')"
          @click="goToToday"
        />
      </template>
    </PhoneTitleHeader>

    <div
      ref="box"
      class="phone-calendar flex min-h-0 flex-1 flex-col overflow-hidden"
      :class="{ 'pb-[calc(0.75rem+env(safe-area-inset-bottom))]': isMonth }"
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
          <Calendar
            :ref="(pane) => setPane(offset, pane)"
            class="min-h-0 flex-1 px-1.5"
            :events="events"
            :config="config"
            :loading="loading"
            :on-click="
              ({ calendarEvent }) =>
                emit('selectEvent', calendarEvent, calendarEvent.fromDate ?? '')
            "
            :on-cell-click="(slot) => slot.isFullDay || emit('selectSlot', slot)"
          >
            <template #header />
            <template #event-description="{ calendarEvent, date }">
              {{ eventRowDescription(calendarEvent, calendarDaySpan(calendarEvent, date)) }}
            </template>
          </Calendar>
        </div>
      </div>
    </div>
    <BottomSheet v-model:open="isPickerOpen">
      <div class="px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2">
        <PhoneMonth
          v-model:month="pickerMonth"
          :first="selected"
          :jump="toToday"
          @pick="pickDate"
        />
      </div>
    </BottomSheet>
  </div>
</template>

<script setup lang="ts">
import type { Dayjs } from 'dayjs/esm'
import { BottomSheet, Button } from 'frappe-ui'
import {
  Calendar,
  calendarDaySpan,
  type CalendarEvent as GridCalendarEvent,
} from 'frappe-ui/experimental'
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

import { createPressFeedback } from '@/apps/calendar/components/mobile/pressFeedback'
import PhoneMonth, { type MonthJump } from '@/apps/calendar/components/PhoneMonth.vue'
import { timeOffIcons } from '@/apps/calendar/components/timeOffIcons'
import dayjs from '@/apps/calendar/utils/dayjs'
import { eventRowDescription } from '@/apps/calendar/utils/eventMeta'
import { weekSpanLabel } from '@/apps/calendar/utils/format'
import { modeForView, viewForMode, type MobileView } from '@/apps/calendar/utils/mobileView'
import { startOfWeek, weekStart } from '@/apps/calendar/utils/weekStart'
import { whenIdle } from '@/platform/idle'
import { hidePhoneBarsOnScroll } from '@/platform/phone-chrome'
import PhoneTitleHeader from '@/platform/phone-chrome/PhoneTitleHeader.vue'
import { createSwipeGesture, dragHeading, type SwipeOffset } from '@/platform/swipe-gesture'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{
  events: GridCalendarEvent[]
  selected: string
  view: MobileView
  now: Date
  loading?: boolean
}>()

const emit = defineEmits<{
  selectDate: [date: string]
  selectEvent: [event: GridCalendarEvent, date: string]
  selectSlot: [slot: { date: Date | string; time: string; isFullDay: boolean }]
  selectView: [view: MobileView]
}>()

const isMonth = computed(() => props.view === 'month')
const isWeek = computed(() => props.view === 'week')
const isDay = computed(() => props.view === 'day')

const isPickerOpen = ref(false)
const pickerMonth = ref(dayjs())

watch(
  isPickerOpen,
  (open) =>
    open && (pickerMonth.value = dayjs(new Date(viewedMonth.value.year, viewedMonth.value.month))),
)

const toToday = (month: Dayjs): MonthJump | null =>
  month.isSame(props.now, 'month')
    ? null
    : { label: __('Today'), to: dayjs(props.now).startOf('month') }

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
    labelsOutsideBox: true,
    hideEmptyAllDay: true,
    eventIcons: timeOffIcons,
    weekStart: weekStart.value,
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
  if (isWeek.value) {
    const start = startOfWeek(day)
    return weekSpanLabel(start.toDate(), start.add(6, 'day').toDate())
  }
  if (isDay.value) return { label: day.format('dddd'), year: day.format('D MMM') }
  return { label: day.format('MMMM'), year: day.format('YYYY') }
})
const showsToday = computed(() => {
  if (props.view === 'agenda') return false
  const day = dayjs(dateFor(heading.value))
  if (isWeek.value) return startOfWeek(day).isSame(startOfWeek(dayjs(props.now)), 'day')
  return day.isSame(props.now, unit.value)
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
  if (!slide.dx) alignNeighbours()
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
.phone-calendar {
  --calendar-gutter: 2.625rem;
}
.phone-calendar :deep([data-day-name]),
.phone-calendar :deep([data-day-number]),
.phone-calendar :deep(.calendar-column [data-time-attr]::before) {
  @apply text-2xs;
}
.phone-calendar :deep(:has(> div > [data-week-row])) {
  border-width: 0;
  border-radius: 0;
  clip-path: inset(0 round var(--radius-6) var(--radius-6) 0 0);
}
.phone-calendar :deep(:has(> div > [data-week-row])::before) {
  content: '';
  position: sticky;
  top: 0;
  z-index: 2;
  display: block;
  height: var(--radius-6);
  margin-bottom: calc(var(--radius-6) * -1);
  border: 1px solid var(--outline-gray-1);
  border-bottom: 0;
  border-radius: var(--radius-6) var(--radius-6) 0 0;
  pointer-events: none;
}
.phone-calendar :deep(:has(> div > [data-week-row])::after) {
  content: '';
  display: block;
  height: 3.5rem;
}
.phone-calendar :deep(:has(> [data-week-row])) {
  overflow: clip;
  border: 1px solid var(--outline-gray-1);
  border-top: 0;
  border-radius: 0 0 var(--radius-6) var(--radius-6);
}

.phone-calendar :deep([data-press-band]) {
  position: absolute;
  z-index: 1;
  pointer-events: none;
  transition: opacity 200ms ease-out;
}
.phone-calendar :deep([data-press-band]::after) {
  content: '';
  position: absolute;
  inset: 2px;
  border-radius: var(--radius-3);
  box-shadow: inset 0 0 0 1.5px var(--outline-gray-8);
}
.phone-calendar :deep([data-press-band][data-released]) {
  opacity: 0;
}
</style>
