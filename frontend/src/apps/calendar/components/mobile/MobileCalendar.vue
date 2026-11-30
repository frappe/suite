<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div
      class="flex h-14 items-center gap-1 border-outline-gray-1 px-1"
      :class="{ 'border-b': !isMonth && !isWeek }"
    >
      <button
        :aria-label="__('Switch view')"
        class="text-ink-gray-6 flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
        @click="openAreaSidebar('calendar')"
      >
        <Menu class="size-5" />
      </button>
      <button
        type="button"
        :aria-label="__('Pick a date')"
        class="flex min-w-0 flex-1 items-center gap-1 text-xl font-medium text-ink-gray-9"
        @click="isPickerOpen = true"
      >
        <span class="min-w-0 truncate">
          <template v-if="isMonth || isWeek">
            {{ title.label }}
            <span class="text-ink-gray-4 font-normal">{{ title.year }}</span>
          </template>
          <template v-else-if="isDay">{{ dayTitle }}</template>
          <template v-else>{{ agendaTitle }}</template>
        </span>
        <ChevronDown class="size-4 shrink-0 text-ink-gray-5" />
      </button>
      <div class="flex shrink-0 items-center">
        <Button
          variant="ghost"
          class="!size-10 !rounded-full"
          :aria-label="__('Previous')"
          @click="step(-1)"
        >
          <ChevronLeft class="size-4 text-ink-gray-7" />
        </Button>
        <Button
          variant="ghost"
          class="!h-10 !rounded-full"
          :label="__('Today')"
          @click="goToToday"
        />
        <Button
          variant="ghost"
          class="!size-10 !rounded-full"
          :aria-label="__('Next')"
          @click="step(1)"
        >
          <ChevronRight class="size-4 text-ink-gray-7" />
        </Button>
      </div>
    </div>

    <Calendar
      :key="view"
      ref="agenda"
      class="min-h-0 flex-1"
      :events="events"
      :config="config"
      :loading="loading"
      :on-click="({ calendarEvent }) => emit('selectEvent', calendarEvent, calendarEvent.fromDate)"
      :on-cell-click="(slot) => emit('selectSlot', slot)"
    >
      <template #header />
      <template #event-description="{ calendarEvent, date }">
        {{ eventRowDescription(calendarEvent, calendarDaySpan(calendarEvent, date)) }}
      </template>
    </Calendar>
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
import { ChevronDown, ChevronLeft, ChevronRight, Menu } from 'lucide-vue-next'
import { computed, ref, useTemplateRef, watch } from 'vue'

import MiniMonth from '@/apps/calendar/components/MiniMonth.vue'
import dayjs from '@/apps/calendar/utils/dayjs'
import { eventRowDescription } from '@/apps/calendar/utils/eventMeta'
import { weekSpanLabel } from '@/apps/calendar/utils/format'
import { modeForView, viewForMode, type MobileView } from '@/apps/calendar/utils/mobileView'
import { openAreaSidebar } from '@/platform/area-sidebar'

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
  }
})

const agenda = useTemplateRef<{
  setCalendarDate: (date: string) => void
  currentMonthYear: string
  currentYear: number
  currentMonth: number
  currentDay: number | null
  activeView: 'Day' | 'Week' | 'Month' | 'Agenda'
  decrement: () => void
  increment: () => void
}>('agenda')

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

const agendaTitle = computed(() => agenda.value?.currentMonthYear || title.value.label)

const dayTitle = computed(() => dayjs(props.selected).format('dddd, D MMM'))

const step = (delta: number) => {
  const unit = isWeek.value ? 'week' : isDay.value ? 'day' : 'month'
  emit('selectDate', dayjs(props.selected).add(delta, unit).format('YYYY-MM-DD'))
}

watch([() => props.selected, () => props.view], ([date]) => agenda.value?.setCalendarDate(date), {
  immediate: true,
  flush: 'post',
})

const todayKey = computed(() => dayjs(props.now).format('YYYY-MM-DD'))

const viewedMonth = computed(() => {
  const day = dayjs(props.selected)
  return { month: day.month(), year: day.year() }
})

const title = computed(() => {
  const day = dayjs(props.selected)
  if (isWeek.value) return weekSpanLabel(day.startOf('week').toDate(), day.endOf('week').toDate())
  return { label: day.format('MMMM'), year: day.format('YYYY') }
})
</script>
