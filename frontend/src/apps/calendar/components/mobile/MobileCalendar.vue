<template>
  <!-- The calendar at phone width: the same four views the desktop has — a day,
	     a week, the month, and an agenda, which is home — each of them the
	     library's own, told to draw no header and one mode. They are one set of
	     events read at four ranges.

	     The week was the last of them to arrive. Seven columns at 390px leave a
	     pill some 40px wide, which is nothing to write a title in until the pills
	     give up what the grid around them already says — their time, which is
	     where they are drawn, and their colour bar, which is their fill. -->
  <div class="flex min-h-0 flex-1 flex-col">
    <!-- Mail's title row: the period in Mail's title size, its year in lighter ink, and the
		     chevron that says a tap on it opens the date picker, the one navigation a swipe cannot
		     do. Today stands at the far end. The views and the calendars are the bottom bar's
		     view tab, as Mail's folders are its folder tab; the ☰ before the title opens the same
		     sheet, since a tab already chosen is no place anyone looks for a menu. A swipe steps
		     the day, the week, the month or the agenda, so the row needs no arrows.

		     The rule under it is the bar's own, drawn where the bar meets content: the day and
		     the agenda, whose views draw none at their top (`noBorder` sees to that). The week
		     and the month open with a row of weekday names, which is the bar's second line, and
		     the grid already draws a rule along its top. -->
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
        <!-- Not hidden when the anchor is already today: a list scrolls, so "on today" and
				     "looking at today" are different things, and it is the second one this answers. -->
        <Button
          variant="ghost"
          class="mr-2 !h-10 !rounded-full"
          :label="__('Today')"
          @click="goToToday"
        />
      </template>
    </PhoneTitleHeader>

    <!-- All four views are the library's own, the ones the desktop reads: the
		     list of days under the week they fall in, the single column with its hours
		     down the side, the seven of those columns the week draws narrow, and the
		     month grid.

		     The phone brings its own header, so the Calendar's header slot is filled
		     with nothing and every mode but the one wanted is turned off. Its date is
		     this view's, pushed in whenever the header moves.

		     The month used to be a grid of this app's own with the selected day's list
		     under it: a second month view to keep in step with the one the desktop
		     draws, which had already started to drift.

		     Keyed on the view: the mode a Calendar opens in is the one it is built with,
		     so switching between them is a new Calendar rather than a message to the old
		     one. -->
    <!-- The box the view slides in. A swipe drags the period with the finger, the one before it
		     and the one after drawn either side of it, so the next comes in with it, as a phone's
		     calendar pages; let go far or fast enough, it goes to that one (`swipe`). The agenda steps
		     by the month it opens on, the window the desktop's arrows move.

		     The lists run under the bottom bar, which steps aside as they scroll, and end with room
		     for it, so their last rows can be scrolled clear of it (`data-phone-scroller`). The month
		     does not scroll, so it ends above the bar's island (56px, 12px under it, and the safe
		     area) rather than leave its last week under it. -->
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
        <!-- The period on screen, and, once the page is idle, the ones either side, a screen's
             width off it: drawn and kept, so a swipe has them at hand, but out of reach of a tap
             and of a screen reader until they are the one on screen. -->
        <div
          v-for="offset in shownPanes"
          :key="`${view}:${offset}`"
          :data-pane="offset"
          class="flex flex-col"
          :class="offset ? 'absolute inset-0' : 'min-h-0 flex-1'"
          :style="offset ? { transform: `translateX(${offset * 100}%)` } : undefined"
          :inert="offset !== 0 || undefined"
          :aria-hidden="offset !== 0 || undefined"
        >
          <!-- The seam between two periods while one slides in: a rule on the edge the neighbour
               meets this one by, drawn over it rather than beside it, so it takes no width. It
               ends where the period does, not in the room left under it for the bottom bar. -->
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
            <!-- The header this list would draw for itself — a month picker, a switcher
				       between four views — is the row above and the sidebar sheet. Passing the
				       slot empty is how that is said. -->
            <template #header />
            <!-- The agenda's rows say what the desktop's do, from the same helper:
				       the line under the title. Who is coming is the count the calendar
				       prints itself at the row's far end, from the event's `participant`. -->
            <template #event-description="{ calendarEvent, date }">
              {{ eventRowDescription(calendarEvent, calendarDaySpan(calendarEvent, date)) }}
            </template>
          </Calendar>
        </div>
      </div>
    </div>
    <!-- The date picker: the sidebar's own month card, in a sheet. A picker is
		     the same object on either device — a month, two arrows and a day to tap —
		     and a header of this view's own meant two copies of the paging and the
		     title, free to drift apart. `touch` is the one thing the two do
		     differently.

		     Its density is its own fetch, so a month paged past the window this view
		     has loaded still says which of its days are busy. -->
    <BottomSheet v-model:open="isPickerOpen">
      <div class="px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <!-- The circle marks the day the view is anchored on, whatever the view:
				     the day itself, the day the week is drawn around, the day the month
				     or the agenda was opened on and paging moves. -->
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
  /** The day both views are on, `YYYY-MM-DD`. */
  selected: string
  view: MobileView
  now: Date
  /** Whether the events for the visible range are still on their way. */
  loading?: boolean
  /** Palette colour per calendar id, for the picker's density ticks. */
  calendarColor: (calendar: string) => string
}>()

const emit = defineEmits<{
  selectDate: [date: string]
  selectEvent: [event: any, date: string]
  /** An empty slot in the day grid: the hour tapped, or its all-day row. */
  selectSlot: [slot: { date: Date | string; time: string; isFullDay: boolean }]
  /** The library moved to another of its views, and the route should follow. */
  selectView: [view: MobileView]
}>()

const isMonth = computed(() => props.view === 'month')
const isWeek = computed(() => props.view === 'week')
const isDay = computed(() => props.view === 'day')

/**
 * The date picker, and the month it is showing — its own, so paging through it
 * moves nothing until a date is picked. It opens on the month of the day the
 * view is on, however far the picker was last paged.
 */
const isPickerOpen = ref(false)
const pickerMonth = ref({ month: 0, year: 0 })

watch(isPickerOpen, (open) => open && (pickerMonth.value = viewedMonth.value))

const pickDate = (date: string) => {
  isPickerOpen.value = false
  emit('selectDate', date)
}

/**
 * One mode, and nothing the phone already draws.
 *
 * The other modes go because the view switcher is the sidebar sheet, the shortcuts
 * go because there is no keyboard, and editing goes because a tap is how the phone
 * scrolls and opens rather than how it creates — the + button is where creating
 * lives, a tapped event opens the same sheet the agenda opens, and a tapped hour
 * opens the same event screen the + button does — `onCellClick` takes the tap
 * before the library's own modal can have it, which is what leaves editing off
 * while the day grid still creates. noBorder leaves the view its top rule and no
 * box: it is the page here, not a pane on one.
 */
const config = computed(() => {
  const mode = modeForView(props.view)
  return {
    defaultMode: mode,
    disableModes: (['Agenda', 'Day', 'Week', 'Month'] as const).filter((other) => other !== mode),
    enableShortcuts: false,
    isEditMode: false,
    noBorder: true,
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

// The library's view of each period drawn, by its offset from the one on screen.
const panes = shallowReactive(new Map<number, CalendarPane>())
// The one on screen.
const agenda = computed(() => panes.get(0))
const box = useTemplateRef<HTMLElement>('box')

// The neighbours wait for the page to be idle: three calendars at once made the first one late.
const neighbours = ref(false)
onMounted(() => whenIdle(() => (neighbours.value = true), 2000))
const shownPanes = computed(() => (neighbours.value ? [0, -1, 1] : [0]))

// Each pane is put on its own period as it is drawn.
const setPane = (offset: number, pane: unknown) => {
  if (!pane) return void panes.delete(offset)
  if (panes.get(offset) === pane) return
  // SAFETY: the ref is only ever set on the library's Calendar, whose exposed state this is.
  const calendar = pane as CalendarPane
  panes.set(offset, calendar)
  calendar.setCalendarDate(dateFor(offset))
  void nextTick(markScrollers)
}

/**
 * The library switching views on its own account, which is this shell's business:
 * on a phone the view is the route, and the route is what the sidebar, the title
 * and the fetch window read.
 *
 * It happens where a view offers a way into another — the month's "+n more" and
 * its date numbers open the day, and so does a tap on the week's own date heads.
 * Left alone, the Calendar drew a day while everything round it still said month.
 *
 * The day it went to comes along: the view is a new Calendar, handed this view's
 * date, and without it the "+n" of the 18th opened on whatever day the month was
 * anchored on. After the flush, once the library has settled on that day.
 */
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

// Today twice over: the anchor, so the strip-less month title follows, and the list
// itself, which is scrolled and would otherwise stay where it was left when the anchor
// it is already on is set again.
const goToToday = () => {
  emit('selectDate', todayKey.value)
  agenda.value?.setCalendarDate(todayKey.value)
}

/**
 * A step back or on, by whatever the view is showing: a month, a week, a day.
 *
 * All of them step by moving the date this view is on, not by asking the Calendar
 * to increment itself — the date is what the route, the title and the fetch
 * window all read, and a Calendar that walked off on its own left the three of
 * them behind: the list paged past the window fetched for the day it opened on
 * and drew its months empty. The agenda steps by the month its window starts on.
 */
const unit = computed(() => (isWeek.value ? 'week' : isDay.value ? 'day' : 'month'))
const dateFor = (offset: number) =>
  dayjs(props.selected).add(offset, unit.value).format('YYYY-MM-DD')
const step = (delta: number) => emit('selectDate', dateFor(delta))

// This view owns the date; the library's follows it, in every pane: a Calendar mounts on its own
// today, and a reload lands on the day in the URL. The view is watched alongside the date because
// switching between the list and the day mounts new Calendars, on today again, beside a date that
// has not changed.
watch(
  [() => props.selected, () => props.view],
  () => {
    for (const [offset, pane] of panes) pane.setCalendarDate(dateFor(offset))
    void nextTick(() => {
      markScrollers()
      // A swipe let go: the neighbour it brought on screen is the one on screen now, so the track
      // goes back under it, unseen.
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

/**
 * The element of a pane that scrolls: the library's own, which it keeps a few boxes down and which
 * this shell has no hold on but the DOM. The one with the most to scroll, the inner one when two
 * have as much (the day keeps a box around its scroller).
 */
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
// Each list's scroller ends with room for the bar (the style below). Not the month's: it does not
// scroll, and ends above the bar instead.
const markScrollers = () => {
  for (const offset of panes.keys())
    scrollerOf(offset)?.toggleAttribute('data-phone-scroller', !isMonth.value)
}

const todayKey = computed(() => dayjs(props.now).format('YYYY-MM-DD'))

const viewedMonth = computed(() => {
  const day = dayjs(dateFor(heading.value))
  return { month: day.month(), year: day.year() }
})

/**
 * The period named, and what the header sets after it in lighter ink: the year, or for a day its
 * date ("Wednesday 9 Sep"), the part a reader checks against the day they meant to open.
 *
 * The week names its days rather than the month it is mostly in — the desktop's
 * header does the same, from the same helper, so a week is read the same way on
 * either device. It is worked out from the day the view is on rather than asked
 * of the library: the date is what this shell owns, and the library's week is
 * the one that date falls in. The agenda names the month it opens on, as the month does.
 *
 * Mid-swipe it names the period a release would land on (`heading`), so the reader knows where
 * letting go takes them before they do.
 */
const title = computed(() => {
  const day = dayjs(dateFor(heading.value))
  if (isWeek.value) return weekSpanLabel(day.startOf('week').toDate(), day.endOf('week').toDate())
  if (isDay.value) return { label: day.format('dddd'), year: day.format('D MMM') }
  return { label: day.format('MMMM'), year: day.format('YYYY') }
})
const titleText = computed(() => `${title.value.label} ${title.value.year ?? ''}`.trim())

// The bottom bar steps aside while the agenda or a day's hours scroll down, as Mail's does over
// its lists. The scroller is the library's own, inside the box.
hidePhoneBarsOnScroll(box, { within: true, showOn: () => props.view })

/**
 * Swiping to the period before or after, as a phone's calendar does: the view follows the finger
 * with its neighbour beside it, and let go past a third of the screen or flung, the neighbour
 * slides the rest of the way in. Short of that it settles back. A drag is only sideways once it is
 * mostly sideways (`createSwipeGesture`), so the hours and the agenda still scroll.
 */
const SLIDE_MS = 250
const gesture = createSwipeGesture()
const slide = reactive({ dx: 0, moving: false })
// The period the swipe under way is headed for: the one a release now would land on, held while
// it slides in, and back to 0 the moment the date moves there.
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

// The neighbour picks up the hours where the period on screen has them, so it comes in at the same
// time of day and stays there once it is the one on screen. Not the agenda's: each list opens on its
// own month.
const alignNeighbours = () => {
  if (props.view === 'agenda') return
  const from = scrollerOf(0)
  if (!from) return
  for (const offset of [-1, 1]) {
    const to = scrollerOf(offset)
    if (to) to.scrollTop = from.scrollTop
  }
}

/**
 * How far above each neighbour's foot its seam stops: by the room under its list's end that is on
 * screen, which the list keeps for the bottom bar (`data-phone-scroller`), as the hours do at
 * midnight. Read as a drag starts, once the neighbours have their hours in place.
 */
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

const onTouchStart = (e: TouchEvent) => {
  if (slide.moving || swapping) return gesture.cancel()
  const touch = e.touches[0]
  if (touch) gesture.start(touch.screenX, touch.screenY, performance.now(), e.touches.length)
}
const onTouchMove = (e: TouchEvent) => {
  const touch = e.touches[0]
  if (!touch) return
  const { phase, dx } = gesture.move(touch.screenX, touch.screenY, performance.now())
  if (phase !== 'drag') return
  if (!slide.dx) {
    alignNeighbours()
    measureSeams()
  }
  slide.dx = dx
  heading.value = dragHeading(dx, box.value?.clientWidth ?? window.innerWidth)
  // The drag is the page's now: the hours under it do not scroll as well.
  if (e.cancelable) e.preventDefault()
}
const onTouchEnd = (e: TouchEvent) => {
  const touch = e.changedTouches[0]
  const width = box.value?.clientWidth ?? window.innerWidth
  const offset = touch ? gesture.end(touch.screenX, performance.now(), width) : null
  heading.value = offset ?? 0
  if (offset === null) return slide.dx && settleTo(0)
  // Before the neighbour is drawn, the step is the whole of it.
  if (!panes.has(offset)) return settleTo(0, () => stepTo(offset))
  settleTo(-offset * width, () => {
    swapping = true
    stepTo(offset)
    // Should the date not move after all, the track is not left off to the side.
    settle = setTimeout(() => {
      if (!swapping) return
      swapping = false
      slide.dx = 0
    }, SLIDE_MS)
  })
}
// The date and the heading move together, so the header never names a period twice over.
const stepTo = (offset: SwipeOffset) => {
  heading.value = 0
  step(offset)
}
const onTouchCancel = () => {
  gesture.cancel()
  heading.value = 0
  if (slide.dx) settleTo(0)
}
</script>

<style scoped>
/* The room a list's end keeps for the bottom bar: its island, 12px under it, and the safe area, with
   a little over so the last row is not flush against it. */
.phone-calendar :deep([data-phone-scroller]) {
  padding-bottom: calc(5rem + env(safe-area-inset-bottom));
}
/* The library leaves the last hour unruled, for the box it draws round the grid to close. Here there
   is no box (`noBorder`), and the room under the grid would leave midnight open. The rule runs on
   under the hours' gutter (the library's bare w-14 box beside the columns, as tall as the day) to
   the screen's edge, as a page ends. */
.phone-calendar :deep([data-time-attr]:not(:has(~ [data-time-attr])) > :first-child),
.phone-calendar :deep([data-phone-scroller] .w-14.shrink-0) {
  border-bottom-width: 1px;
}
</style>
