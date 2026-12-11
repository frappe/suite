<template>
  <div v-if="touch" class="flex h-full min-h-0 flex-col bg-surface-base text-ink-gray-8">
    <div v-show="!subpageTitle" class="flex min-h-0 flex-1 flex-col">
      <header
        class="flex shrink-0 items-center gap-2 pb-2.5 pl-2 pr-4 pt-[calc(env(safe-area-inset-top)+0.875rem)]"
      >
        <Button variant="ghost" icon="lucide-x" :aria-label="__('Close')" @click="requestClose" />
        <!-- A new form's kinds stand in for its heading, so the page starts with one row. -->
        <template v-if="tabs.length > 1 && !loading">
          <h1 class="sr-only">{{ heading }}</h1>
          <TabButtons v-model="kind" :options="tabs" class="min-w-0" />
          <div class="flex-1" />
        </template>
        <h1 v-else class="min-w-0 flex-1 truncate text-base font-medium">{{ heading }}</h1>
        <AdaptiveDropdown v-if="event" :options="[deleteOption]">
          <Button
            variant="ghost"
            icon="lucide-more-horizontal"
            :disabled="isDeleting"
            :aria-label="__('Event options')"
          />
        </AdaptiveDropdown>
      </header>
      <div
        v-if="loading"
        class="flex flex-1 items-center justify-center"
        role="status"
        :aria-label="__('Loading')"
      >
        <LoadingIndicator class="size-5 text-ink-gray-5" />
      </div>
      <div v-else ref="scroller" class="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div ref="scrolled" class="flex flex-col gap-5 px-4 pb-2 pt-3">
          <div ref="titleSlot" class="empty:hidden" />
          <!-- A card as the event's others are, its rows laid out as theirs. The picked days sit in
               its heading and open the month in a sheet, so the card holds only what goes with
               them; a tab with nothing to add there shows the heading alone. -->
          <SectionCard icon="lucide-clock" :title="__('When')">
            <template #actions>
              <button
                type="button"
                class="flex h-7 shrink-0 items-center gap-1.5 rounded-4 text-base text-ink-gray-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
                aria-haspopup="dialog"
                @click="showMonth = true"
              >
                {{ rangeLabel(range) }}
                <span
                  class="lucide-chevron-down size-4 shrink-0 text-ink-gray-5"
                  aria-hidden="true"
                />
              </button>
            </template>
            <div v-if="whenHasRows" class="flex flex-col gap-3 px-3.5 pb-3.5 pt-1.5">
              <WhenFields v-if="activeWhen" :model-value="activeWhen" :range touch />
              <div ref="aside" class="flex flex-col gap-2 empty:hidden" />
            </div>
          </SectionCard>
          <BottomSheet v-model:open="showMonth" :title="rangeLabel(range)">
            <div class="flex flex-col gap-3 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
              <RangeMonth :range touch @pick="pick" />
              <Button
                variant="solid"
                size="md"
                :label="__('Done')"
                class="w-full"
                @click="showMonth = false"
              />
            </div>
          </BottomSheet>
          <template v-for="tab in tabs" :key="tab.value">
            <component
              :is="BODIES[tab.value]"
              :ref="(body: unknown) => keepBody(tab.value, body)"
              v-show="kind === tab.value"
              v-bind="bodyProps(tab.value)"
              touch
              :footer-to="footer"
              :aside-to="aside"
              :active="kind === tab.value"
              @saved="saved"
              @created="(made: CreatedEvent) => emit('created', made)"
            />
          </template>
        </div>
        <div
          ref="footer"
          class="sticky bottom-0 mt-auto border-t bg-surface-base px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-3"
          :class="{ 'border-transparent': atEnd }"
        />
      </div>
    </div>
    <!-- A screen of the form's own, such as the guests: it takes the page's place, and its header
         goes back to the form. -->
    <div v-show="subpageTitle" class="flex min-h-0 flex-1 flex-col">
      <header
        class="flex shrink-0 items-center gap-2 pb-2.5 pl-2 pr-4 pt-[calc(env(safe-area-inset-top)+0.875rem)]"
      >
        <Button
          variant="ghost"
          icon="lucide-chevron-left"
          :aria-label="__('Back')"
          @click="subpage.close"
        />
        <h2 class="min-w-0 flex-1 truncate text-base font-medium">{{ subpageTitle }}</h2>
      </header>
      <div
        ref="subpageBody"
        class="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-1"
      />
    </div>
  </div>
  <div v-else class="flex h-[46rem] max-h-[calc(100dvh-4rem)] flex-col text-ink-gray-8">
    <div class="flex items-center gap-3 border-b px-6 py-4">
      <!-- As on the phone, a new form's kinds stand in for its heading, which only a screen reader
           hears. -->
      <DialogTitle
        class="text-md font-semibold"
        :class="{ 'sr-only': tabs.length > 1 && !loading }"
      >
        {{ heading }}
      </DialogTitle>
      <DialogDescription class="sr-only">
        {{ event ? __('Edit this calendar event.') : __('Pick the days, then what they are for.') }}
      </DialogDescription>
      <TabButtons v-if="tabs.length > 1 && !loading" v-model="kind" :options="tabs" />
      <div class="ml-auto flex items-center gap-1">
        <Dropdown v-if="event" :options="[deleteOption]">
          <Button
            variant="ghost"
            icon="lucide-more-horizontal"
            :disabled="isDeleting"
            :aria-label="__('Event options')"
          />
        </Dropdown>
        <Button variant="ghost" icon="lucide-x" :aria-label="__('Close')" @click="requestClose" />
      </div>
    </div>
    <div
      v-if="loading"
      class="flex flex-1 items-center justify-center"
      role="status"
      :aria-label="__('Loading')"
    >
      <LoadingIndicator class="size-5 text-ink-gray-5" />
    </div>
    <div v-else class="flex min-h-0 flex-1">
      <!-- Seven square days wide, and in from the edge as far as the heading above. -->
      <div
        class="box-content flex w-63 shrink-0 flex-col gap-3 overflow-y-auto border-r border-outline-gray-1 px-6 py-5"
      >
        <RangeMonth :range @pick="pick" />
        <WhenFields v-if="activeWhen" :model-value="activeWhen" :range />
        <div ref="aside" class="flex flex-col gap-2 empty:hidden" />
      </div>
      <div class="min-w-0 flex-1 overflow-y-auto px-6 py-5">
        <template v-for="tab in tabs" :key="tab.value">
          <component
            :is="BODIES[tab.value]"
            :ref="(body: unknown) => keepBody(tab.value, body)"
            v-show="kind === tab.value"
            v-bind="bodyProps(tab.value)"
            :footer-to="footer"
            :aside-to="aside"
            :active="kind === tab.value"
            @saved="saved"
            @created="(made: CreatedEvent) => emit('created', made)"
          />
        </template>
      </div>
    </div>
    <div ref="footer" class="flex items-center gap-2 border-t px-6 py-3.5" />
  </div>
  <template v-if="event">
    <RecurringScopeModal
      v-model="showScopeModal"
      v-bind="deleteScopeModalProps"
      @confirm="deleteScope"
    />
    <AdaptiveDialog
      v-model:open="askDeleteNotify"
      v-bind="NOTIFY_DELETE_OPTIONS"
      :actions="notifyActions((notify) => pendingDelete?.(notify), isMobile)"
    />
  </template>
</template>

<script setup lang="ts">
import { useEventListener, useResizeObserver } from '@vueuse/core'
import { BottomSheet, Button, Dropdown, LoadingIndicator, TabButtons } from 'frappe-ui'
import { DialogDescription, DialogTitle } from 'reka-ui'
import { computed, provide, reactive, ref, useTemplateRef, watch } from 'vue'

import DatesFirstEvent from '@/apps/calendar/components/DatesFirst/DatesFirstEvent.vue'
import DatesFirstLeave from '@/apps/calendar/components/DatesFirst/DatesFirstLeave.vue'
import DatesFirstTimeOff from '@/apps/calendar/components/DatesFirst/DatesFirstTimeOff.vue'
import type { DatesFirstStart, Kind, When } from '@/apps/calendar/components/DatesFirst/kinds'
import RangeMonth from '@/apps/calendar/components/DatesFirst/RangeMonth.vue'
import SectionCard from '@/apps/calendar/components/DatesFirst/SectionCard.vue'
import { FORM_SUBPAGE, type FormSubpage } from '@/apps/calendar/components/DatesFirst/subpage'
import type { EditedEvent } from '@/apps/calendar/components/DatesFirst/useEventUpdate'
import WhenFields from '@/apps/calendar/components/DatesFirst/WhenFields.vue'
import RecurringScopeModal from '@/apps/calendar/components/Modals/RecurringScopeModal.vue'
import { useEventDelete } from '@/apps/calendar/composables/useEventDelete'
import { useFrappeSite } from '@/apps/calendar/composables/useFrappeSite'
import {
  LEAVE_APPLICATION,
  useLeaveApplication,
} from '@/apps/calendar/composables/useLeaveApplication'
import dayjs from '@/apps/calendar/utils/dayjs'
import { pickDay, rangeLabel, type DayRange } from '@/apps/calendar/utils/dayRange'
import { DEFAULT_DURATION_MINUTES, occurrenceStart } from '@/apps/calendar/utils/eventWrite'
import { newEventTimes, type CreatedEvent } from '@/apps/calendar/utils/newEventDraft'
import { notifyActions } from '@/apps/calendar/utils/notifyActions'
import {
  isTimeOff,
  timeOffFormOf,
  timeOffSeriesOf,
  type TimeOffOccurrence,
} from '@/apps/calendar/utils/timeOff'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { useFrappeAccount } from '@/platform/frappe-account'
import { useHistoryEntry } from '@/platform/history-entry'
import { slideChange } from '@/platform/page-slide'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const {
  start,
  event = null,
  loading,
  askBeforeLeaving,
  createdAction,
  touch = false,
  shown = true,
} = defineProps<{
  start: DatesFirstStart
  /** An event to edit: the form opens on it, without the kinds to pick from. */
  event?: EditedEvent | null
  /** The account and its calendars are still coming: the dialog shows, the form waits. */
  loading?: boolean
  askBeforeLeaving?: boolean
  createdAction?: (created: CreatedEvent) => { label: string; onClick: () => void }
  /** Laid out for a phone page: a header of its own, one column and a sticky footer. */
  touch?: boolean
  /** Off while the dialog around the form fades out. */
  shown?: boolean
}>()
const emit = defineEmits<{ saved: []; created: [event: CreatedEvent]; close: [] }>()

const { isMobile } = useScreenSize()
const { connectedAs } = useFrappeAccount()
const site = useFrappeSite()

const footer = useTemplateRef<HTMLElement>('footer')
const aside = useTemplateRef<HTMLElement>('aside')
const titleSlot = useTemplateRef<HTMLElement>('titleSlot')
// The footer floats over the form with a line above it until the form's end comes up, where it
// rests on the page.
const scroller = useTemplateRef<HTMLElement>('scroller')
const scrolled = useTemplateRef<HTMLElement>('scrolled')
const atEnd = ref(true)
const checkEnd = () => {
  const el = scroller.value
  atEnd.value = !el || el.scrollHeight - el.scrollTop - el.clientHeight <= 1
}
useResizeObserver(scroller, checkEnd)
useResizeObserver(scrolled, checkEnd)
useEventListener(scroller, 'scroll', checkEnd, { passive: true })
const showMonth = ref(false)

const subpageBody = useTemplateRef<HTMLElement>('subpageBody')
const subpageTitle = ref<string | null>(null)
// Back closes the open screen before it leaves the form.
useHistoryEntry(
  computed({
    get: () => subpageTitle.value !== null,
    set: (open) => {
      if (!open) subpageTitle.value = null
    },
  }),
)
const subpage: FormSubpage = {
  target: subpageBody,
  shown: subpageTitle,
  open: (title) => void slideChange('forward', () => void (subpageTitle.value = title)),
  close: () => void slideChange('back', () => void (subpageTitle.value = null)),
}
provide(FORM_SUBPAGE, subpage)

// Time off opens on its whole series, the way it was set; any other event on the occurrence.
const timeOff = event && isTimeOff(event) ? timeOffSeriesOf(event as EditedTimeOff) : null
const timeOffOpened = timeOff && timeOffFormOf(timeOff)
const opened = event && !timeOff ? openedWhen(event) : null
const firstDay = dayjs(start.day).format('YYYY-MM-DD')
// An event made from somewhere else opens on the days and times it was given.
const drafted = start.draft?.start
  ? newEventTimes(
      start.draft,
      { date: firstDay, time: '10:00', isAllDay: false },
      DEFAULT_DURATION_MINUTES,
    )
  : null
const range = ref<DayRange>(
  opened?.range ??
    (timeOffOpened
      ? { first: timeOffOpened.startDate, last: timeOffOpened.endDate }
      : drafted
        ? { first: drafted.startDate, last: drafted.endDate }
        : { first: firstDay, last: firstDay }),
)
const extending = ref(false)
const pick = (day: string) => {
  const next = pickDay(range.value, extending.value, day)
  range.value = next.range
  extending.value = next.extending
}

const leave = useLeaveApplication(() => (shown && connectedAs.value ? range.value : null))
provide(LEAVE_APPLICATION, leave)

const tabs = computed(() =>
  timeOff
    ? [{ value: 'time-off' as const, label: __('Time off') }]
    : event || start.draft
      ? [{ value: 'event' as const, label: __('Event') }]
      : kindTabs.value,
)
const kindTabs = computed(() => [
  { value: 'event' as const, label: __('Event'), iconLeft: 'lucide-calendar' },
  { value: 'time-off' as const, label: __('Time off'), iconLeft: 'lucide-tree-palm' },
  ...(connectedAs.value
    ? [
        {
          value: 'leave' as const,
          label: __('Leave application'),
          iconLeft: 'lucide-file-clock',
        },
      ]
    : []),
])

const chosen = ref<Kind>(timeOff ? 'time-off' : start.kind)
const kind = computed({
  get: () => (tabs.value.some((tab) => tab.value === chosen.value) ? chosen.value : 'event'),
  set: (value: string | number) => {
    const picked = tabs.value.find((tab) => tab.value === value)
    if (picked) chosen.value = picked.value
  },
})

const eventStart = () =>
  start.time ??
  // The next whole hour today, unless that runs into tomorrow.
  (dayjs(range.value.first).isToday() && dayjs().hour() < 22
    ? dayjs().add(1, 'hour').startOf('hour').format('HH:mm')
    : '10:00')
const hourAfter = (time: string) =>
  dayjs(time, 'HH:mm').add(DEFAULT_DURATION_MINUTES, 'minute').format('HH:mm')

const draftedWhen: When | null = drafted && {
  isAllDay: drafted.isAllDay,
  startTime: drafted.isAllDay ? eventStart() : drafted.startTime,
  endTime: drafted.isAllDay ? hourAfter(eventStart()) : drafted.endTime,
  recurrence_rule: {},
}
const eventWhen = reactive<When>(
  opened?.when ??
    draftedWhen ?? {
      isAllDay: !!start.allDay,
      startTime: eventStart(),
      endTime: hourAfter(eventStart()),
      recurrence_rule: {},
    },
)
const timeOffWhen = reactive<When>(
  timeOffOpened
    ? {
        isAllDay: timeOffOpened.isAllDay,
        startTime: timeOffOpened.startTime,
        endTime: timeOffOpened.endTime,
        recurrence_rule: timeOffOpened.recurrence_rule as When['recurrence_rule'],
      }
    : { isAllDay: true, startTime: '09:00', endTime: '13:00', recurrence_rule: {} },
)
const activeWhen = computed(() =>
  kind.value === 'event' ? eventWhen : kind.value === 'time-off' ? timeOffWhen : null,
)
// The leave tab puts its half day row in the When card, once HR has said what leave there is.
const whenHasRows = computed(
  () =>
    !!activeWhen.value || (kind.value === 'leave' && !!leave.formData.value?.leave_types.length),
)

let defaultTimes = `${eventWhen.startTime}|${eventWhen.endTime}`
watch(
  () => range.value.first,
  () => {
    if (
      event ||
      drafted ||
      start.time ||
      `${eventWhen.startTime}|${eventWhen.endTime}` !== defaultTimes
    )
      return
    eventWhen.startTime = eventStart()
    eventWhen.endTime = hourAfter(eventWhen.startTime)
    defaultTimes = `${eventWhen.startTime}|${eventWhen.endTime}`
  },
)
watch(
  () => range.value.first !== range.value.last,
  (several) => {
    if (several) eventWhen.isAllDay = true
  },
)

const BODIES = { event: DatesFirstEvent, 'time-off': DatesFirstTimeOff, leave: DatesFirstLeave }
const bodyProps = (body: Kind) => {
  if (body === 'leave') return { range: range.value, site: site.value }
  if (body === 'event')
    return {
      range: range.value,
      when: eventWhen,
      editing: event ?? null,
      draft: start.draft,
      askBeforeLeaving,
      createdAction,
      titleTo: titleSlot.value,
    }
  return { range: range.value, when: timeOffWhen, editing: timeOff, titleTo: titleSlot.value }
}

const heading = computed(() =>
  !event
    ? start.draft
      ? __('New event')
      : __('New')
    : timeOff
      ? __('Edit time off')
      : event.isDraft
        ? __('Edit draft')
        : __('Edit event'),
)
const {
  deleteOption,
  isDeleting,
  showScopeModal,
  deleteScopeModalProps,
  deleteScope,
  showNotifyModal: askDeleteNotify,
  pendingDelete,
  NOTIFY_DELETE_OPTIONS,
} = useEventDelete(
  () => event ?? undefined,
  () => saved(),
)

type EditedTimeOff = EditedEvent & TimeOffOccurrence

/** The days and times an opened event takes, as the form shows them. */
function openedWhen(opened: EditedEvent & { duration?: string; recurrence_rule?: unknown }) {
  const begins = occurrenceStart(opened)
  const ends = begins.add(dayjs.duration(opened.duration ?? 'PT0S'))
  const lastDay = opened.isAllDay ? ends.subtract(1, 'day') : ends
  const rule = opened.recurrence_rule
  return {
    range: { first: begins.format('YYYY-MM-DD'), last: lastDay.format('YYYY-MM-DD') },
    when: {
      isAllDay: !!opened.isAllDay,
      startTime: begins.format('HH:mm'),
      endTime: ends.format('HH:mm'),
      recurrence_rule: (rule && typeof rule === 'object' ? rule : {}) as When['recurrence_rule'],
    },
  }
}

// Closing by ✕, Esc, a click outside or Back asks the event's form first: it may keep what was
// written as a draft, or ask before losing edits. Time off and leave just close.
type Leavable = { leave: () => Promise<boolean> }
let eventBody: Leavable | null = null
const keepBody = (tab: string, body: unknown) => {
  if (tab === 'event') eventBody = body as Leavable | null
}
/** Whether the form may go now. Keeping a draft saves it, and the form goes by its save. */
const canLeave = () =>
  kind.value !== 'event' || !eventBody ? Promise.resolve(true) : eventBody.leave()
async function requestClose() {
  if (await canLeave()) emit('close')
}
defineExpose({ canLeave, requestClose })

const saved = () => emit('saved')
</script>
