<template>
  <div v-if="touch" class="relative flex h-full min-h-0 flex-col bg-surface-base text-ink-gray-8">
    <div
      class="flex min-h-0 flex-1 flex-col"
      :class="{ 'invisible absolute inset-0': subpageTitle !== null }"
      :inert="subpageTitle !== null"
    >
      <h1 class="sr-only">{{ heading }}</h1>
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
          <TabButtons
            v-if="tabs.length > 1"
            v-model="kind"
            :options="tabs"
            variant="ghost"
            size="md"
            class="w-full [&>div>[data-slot=tab-button]]:flex-1 [&>div]:w-full [&_[data-slot=tab-button]>span]:w-full"
          />
          <div v-if="event" class="flex items-center gap-1">
            <div ref="titleSlot" class="min-w-0 flex-1" />
            <AdaptiveDropdown :options="[deleteOption]">
              <Button
                variant="ghost"
                icon="lucide-more-horizontal"
                class="ms-auto shrink-0"
                :disabled="isDeleting"
                :aria-label="__('Event options')"
              />
            </AdaptiveDropdown>
          </div>
          <div v-else ref="titleSlot" class="empty:hidden" />
          <SectionCard icon="lucide-clock" :title="__('When')">
            <template #actions>
              <button
                type="button"
                class="flex h-7 shrink-0 items-center gap-1.5 rounded-4 text-base text-ink-gray-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
                aria-haspopup="dialog"
                :disabled="guest"
                @click="showMonth = true"
              >
                {{ rangeLabel(range) }}
                <span
                  v-if="!guest"
                  class="lucide-chevron-down size-4 shrink-0 text-ink-gray-5"
                  aria-hidden="true"
                />
              </button>
            </template>
            <div v-if="whenHasRows" class="flex flex-col gap-3 px-3.5 pb-3.5 pt-1.5">
              <WhenFields
                v-if="activeWhen"
                :model-value="activeWhen"
                :range
                :readonly="guest"
                touch
              />
              <div ref="aside" class="flex flex-col gap-2 empty:hidden" />
            </div>
          </SectionCard>
          <BottomSheet v-model:open="showMonth" :title="rangeLabel(range)">
            <div class="flex flex-col gap-3 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
              <RangeMonth :range touch @pick="pick" />
              <Button
                variant="solid"
                size="lg"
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
    <div v-show="subpageTitle" class="flex min-h-0 flex-1 flex-col">
      <header class="flex shrink-0 items-center gap-2 pb-2.5 pl-2 pr-4">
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
      <DialogTitle
        class="text-md font-semibold"
        :class="{ 'sr-only': tabs.length > 1 && !loading }"
      >
        {{ heading }}
      </DialogTitle>
      <DialogDescription class="sr-only">
        {{ event ? __('Edit this calendar event.') : __('Pick the days, then what they are for.') }}
      </DialogDescription>
      <div v-if="tabs.length > 1 && !loading" class="-my-4 flex items-end self-stretch">
        <TabButtons
          v-model="kind"
          :options="tabs"
          variant="underline"
          class="-mb-px [&_[role=radio]]:pb-1.5"
        />
      </div>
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
      <div
        class="box-content flex w-63 shrink-0 flex-col gap-3 overflow-y-auto border-r border-outline-gray-1 px-6 py-5"
      >
        <RangeMonth :range :disabled="guest" @pick="pick" />
        <WhenFields v-if="activeWhen" :model-value="activeWhen" :range :readonly="guest" />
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
import { computed, provide, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue'

import DatesFirstEvent from '@/apps/calendar/components/DatesFirst/DatesFirstEvent.vue'
import DatesFirstLeave from '@/apps/calendar/components/DatesFirst/DatesFirstLeave.vue'
import DatesFirstTimeOff from '@/apps/calendar/components/DatesFirst/DatesFirstTimeOff.vue'
import type { DatesFirstStart, Kind, When } from '@/apps/calendar/components/DatesFirst/kinds'
import RangeMonth from '@/apps/calendar/components/DatesFirst/RangeMonth.vue'
import { FORM_SUBPAGE, type FormSubpage } from '@/apps/calendar/components/DatesFirst/subpage'
import type { EditedEvent } from '@/apps/calendar/components/DatesFirst/useEventUpdate'
import WhenFields from '@/apps/calendar/components/DatesFirst/WhenFields.vue'
import RecurringScopeModal from '@/apps/calendar/components/Modals/RecurringScopeModal.vue'
import SectionCard from '@/apps/calendar/components/SectionCard.vue'
import { useEventDelete } from '@/apps/calendar/composables/useEventDelete'
import { useFrappeSite } from '@/apps/calendar/composables/useFrappeSite'
import { useGuestCopy } from '@/apps/calendar/composables/useGuestCopy'
import {
  LEAVE_APPLICATION,
  useLeaveApplication,
} from '@/apps/calendar/composables/useLeaveApplication'
import dayjs from '@/apps/calendar/utils/dayjs'
import { pickDay, rangeLabel, type DayRange } from '@/apps/calendar/utils/dayRange'
import { eventBounds } from '@/apps/calendar/utils/eventTime'
import { DEFAULT_DURATION_MINUTES, occurrenceStart } from '@/apps/calendar/utils/eventWrite'
import { newEventTimes, type CreatedEvent } from '@/apps/calendar/utils/newEventDraft'
import { notifyActions } from '@/apps/calendar/utils/notifyActions'
import { isTimeOff, timeOffFormOf, timeOffSeriesOf } from '@/apps/calendar/utils/timeOff'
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
  event?: EditedEvent | null
  loading?: boolean
  askBeforeLeaving?: boolean
  createdAction?: (created: CreatedEvent) => { label: string; onClick: () => void }
  touch?: boolean
  shown?: boolean
}>()
const emit = defineEmits<{ saved: []; created: [event: CreatedEvent]; close: [] }>()

const { isMobile } = useScreenSize()
const { connectedAs } = useFrappeAccount()
const site = useFrappeSite()

const footer = useTemplateRef<HTMLElement>('footer')
const aside = useTemplateRef<HTMLElement>('aside')
const titleSlot = useTemplateRef<HTMLElement>('titleSlot')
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
  open: (title) => void slideChange('sheet-forward', () => void (subpageTitle.value = title)),
  close: () => void slideChange('sheet-back', () => void (subpageTitle.value = null)),
}
provide(FORM_SUBPAGE, subpage)

const timeOff =
  event && isTimeOff(event) && event.duration
    ? timeOffSeriesOf({ ...event, duration: event.duration })
    : null
const timeOffOpened = timeOff && timeOffFormOf(timeOff)
const opened = event && !timeOff ? openedWhen(event) : null

const organisedElsewhere = useGuestCopy()
const guest = computed(() => !!event && !timeOff && organisedElsewhere(event))
const firstDay = dayjs(start.day).format('YYYY-MM-DD')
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
  { value: 'time-off' as const, label: __('Time off'), iconLeft: 'lucide-calendar-off' },
  ...(connectedAs.value
    ? [
        {
          value: 'leave' as const,
          label: __('Leave application'),
          iconLeft: 'lucide-tree-palm',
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
        recurrence_rule: timeOffOpened.recurrence_rule,
      }
    : { isAllDay: true, startTime: '09:00', endTime: '13:00', recurrence_rule: {} },
)
const activeWhen = computed(() =>
  kind.value === 'event' ? eventWhen : kind.value === 'time-off' ? timeOffWhen : null,
)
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
  if (body === 'leave') return { range: range.value, site: site.value, titleTo: titleSlot.value }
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

function openedWhen(opened: EditedEvent) {
  const begins = occurrenceStart(opened)
  const { end: ends, lastDay } = eventBounds(begins, opened.duration, !!opened.isAllDay)
  return {
    range: { first: begins.format('YYYY-MM-DD'), last: lastDay },
    when: {
      isAllDay: !!opened.isAllDay,
      startTime: begins.format('HH:mm'),
      endTime: ends.format('HH:mm'),
      recurrence_rule: opened.recurrence_rule ?? {},
    },
  }
}

type Leavable = { leave: () => Promise<boolean>; held: boolean }
const eventBody = shallowRef<Leavable | null>(null)
const keepBody = (tab: string, body: unknown) => {
  if (tab !== 'event') return
  // SAFETY: the event tab's ref is always DatesFirstEvent, which exposes `leave` and `held`.
  eventBody.value = body as Leavable | null
}
const canLeave = () =>
  kind.value !== 'event' || !eventBody.value ? Promise.resolve(true) : eventBody.value.leave()
async function requestClose() {
  if (await canLeave()) emit('close')
}
const held = computed(() => kind.value === 'event' && !!eventBody.value?.held)
defineExpose({ canLeave, requestClose, held })

const saved = () => emit('saved')
</script>
