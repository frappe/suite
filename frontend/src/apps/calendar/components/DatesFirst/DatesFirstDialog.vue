<template>
  <BottomSheet v-if="isMobile" v-model:open="open" :title="heading">
    <div class="flex flex-col gap-5 px-4 pt-3 text-ink-gray-8">
      <TabButtons v-if="!event" v-model="kind" :options="tabs" />
      <div class="flex flex-col gap-3">
        <RangeMonth :range touch @pick="pick" />
        <WhenFields v-if="activeWhen" :model-value="activeWhen" :range />
        <div ref="aside" class="flex flex-col gap-2 empty:hidden" />
      </div>
      <template v-for="tab in tabs" :key="tab.value">
        <component
          :is="BODIES[tab.value]"
          v-show="kind === tab.value"
          v-bind="bodyProps(tab.value)"
          touch
          :footer-to="footer"
          :aside-to="aside"
          :active="kind === tab.value"
          @saved="saved"
          @cancel="open = false"
        />
      </template>
    </div>
    <div
      ref="footer"
      class="sticky bottom-0 mt-5 border-t bg-surface-base px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-3"
    />
  </BottomSheet>
  <Dialog v-else v-model:open="open" size="4xl" bare>
    <div class="flex h-[46rem] max-h-[calc(100dvh-4rem)] flex-col text-ink-gray-8">
      <div class="flex items-center gap-3 border-b px-6 py-4">
        <DialogTitle class="text-md font-semibold">{{ heading }}</DialogTitle>
        <DialogDescription class="sr-only">
          {{
            event ? __('Edit this calendar event.') : __('Pick the days, then what they are for.')
          }}
        </DialogDescription>
        <TabButtons v-if="!event" v-model="kind" :options="tabs" />
        <div class="ml-auto flex items-center gap-1">
          <Dropdown v-if="event" :options="[deleteOption]">
            <Button
              variant="ghost"
              icon="lucide-more-horizontal"
              :disabled="isDeleting"
              :aria-label="__('Event options')"
            />
          </Dropdown>
          <Button variant="ghost" icon="lucide-x" :aria-label="__('Close')" @click="open = false" />
        </div>
      </div>
      <div class="flex min-h-0 flex-1">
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
              v-show="kind === tab.value"
              v-bind="bodyProps(tab.value)"
              :footer-to="footer"
              :aside-to="aside"
              :active="kind === tab.value"
              @saved="saved"
              @cancel="open = false"
            />
          </template>
        </div>
      </div>
      <div ref="footer" class="flex items-center gap-2 border-t px-6 py-3.5" />
    </div>
  </Dialog>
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
import { BottomSheet, Button, Dialog, Dropdown, TabButtons } from 'frappe-ui'
import { DialogDescription, DialogTitle } from 'reka-ui'
import { computed, provide, reactive, ref, useTemplateRef, watch } from 'vue'

import DatesFirstEvent from '@/apps/calendar/components/DatesFirst/DatesFirstEvent.vue'
import DatesFirstLeave from '@/apps/calendar/components/DatesFirst/DatesFirstLeave.vue'
import DatesFirstTimeOff from '@/apps/calendar/components/DatesFirst/DatesFirstTimeOff.vue'
import type { DatesFirstStart, Kind, When } from '@/apps/calendar/components/DatesFirst/kinds'
import RangeMonth from '@/apps/calendar/components/DatesFirst/RangeMonth.vue'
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
import { pickDay, type DayRange } from '@/apps/calendar/utils/dayRange'
import { DEFAULT_DURATION_MINUTES, occurrenceStart } from '@/apps/calendar/utils/eventWrite'
import { notifyActions } from '@/apps/calendar/utils/notifyActions'
import {
  isTimeOff,
  timeOffFormOf,
  timeOffSeriesOf,
  type TimeOffOccurrence,
} from '@/apps/calendar/utils/timeOff'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useFrappeAccount } from '@/platform/frappe-account'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const { start, event = null } = defineProps<{
  start: DatesFirstStart
  /** An event to edit: the form opens on it, without the kinds to pick from. */
  event?: EditedEvent | null
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [] }>()

const { isMobile } = useScreenSize()
const { connectedAs } = useFrappeAccount()
const site = useFrappeSite()

const footer = useTemplateRef<HTMLElement>('footer')
const aside = useTemplateRef<HTMLElement>('aside')

// Time off opens on its whole series, the way it was set; any other event on the occurrence.
const timeOff = event && isTimeOff(event) ? timeOffSeriesOf(event as EditedTimeOff) : null
const timeOffOpened = timeOff && timeOffFormOf(timeOff)
const opened = event && !timeOff ? openedWhen(event) : null
const firstDay = dayjs(start.day).format('YYYY-MM-DD')
const range = ref<DayRange>(
  opened?.range ??
    (timeOffOpened
      ? { first: timeOffOpened.startDate, last: timeOffOpened.endDate }
      : { first: firstDay, last: firstDay }),
)
const extending = ref(false)
const pick = (day: string) => {
  const next = pickDay(range.value, extending.value, day)
  range.value = next.range
  extending.value = next.extending
}

const leave = useLeaveApplication(() => (open.value && connectedAs.value ? range.value : null))
provide(LEAVE_APPLICATION, leave)

const tabs = computed(() =>
  timeOff
    ? [{ value: 'time-off' as const, label: __('Time off') }]
    : event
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
          iconLeft: 'lucide-file-check',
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

const eventWhen = reactive<When>(
  opened?.when ?? {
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

let defaultTimes = `${eventWhen.startTime}|${eventWhen.endTime}`
watch(
  () => range.value.first,
  () => {
    if (event || start.time || `${eventWhen.startTime}|${eventWhen.endTime}` !== defaultTimes)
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
  if (body === 'event') return { range: range.value, when: eventWhen, editing: event ?? null }
  return { range: range.value, when: timeOffWhen, editing: timeOff }
}

const heading = computed(() =>
  !event
    ? __('New')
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

const saved = () => {
  emit('saved')
  open.value = false
}
</script>
