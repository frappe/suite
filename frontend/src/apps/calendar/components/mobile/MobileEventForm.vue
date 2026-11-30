<template>
  <div
    class="fixed inset-x-0 z-30 flex flex-col overflow-hidden bg-surface-base"
    :style="{ top: `${keyboardTop}px`, height: `${viewportHeight}px` }"
  >
    <template v-for="s in SCREENS" :key="s">
      <Transition :name="s === 'form' ? 'screen-form' : 'screen-participants'">
        <div v-show="screen === s" class="flex min-h-0 flex-1 flex-col">
          <MobileScreenHeader
            :title="s === 'form' ? title : __('Participants')"
            :back="s !== 'form'"
            @leave="leaveScreen"
          >
            <Button
              v-if="s === 'form'"
              variant="solid"
              class="!rounded-9 shrink-0"
              :label="__('Save')"
              :disabled="disableSave"
              @click="emit('save')"
            />
          </MobileScreenHeader>
          <template v-if="s === 'form'">
            <div class="min-h-0 flex-1 overflow-y-auto pb-10">
              <div class="mb-3 mt-1 px-4">
                <input
                  ref="titleInput"
                  v-model="event.title"
                  :autofocus="isNew"
                  :placeholder="__('Add title')"
                  class="w-full border-0 border-b border-outline-gray-1 bg-transparent px-0 pb-2.5 pt-2 text-xl font-medium text-ink-gray-9 placeholder:font-normal placeholder:text-ink-gray-3 focus:border-outline-gray-2 focus:ring-0"
                />
              </div>

              <div :class="GROUP">
                <div :class="ROW">
                  <Clock :class="ICON" />
                  <span class="flex-1">{{ __('All day') }}</span>
                  <Switch
                    :model-value="event.isAllDay"
                    @update:model-value="(value: boolean) => emit('setAllDay', value)"
                  />
                </div>
                <div :class="ROW">
                  <CalendarDays :class="ICON" />
                  <span class="flex-1">{{ __('Starts') }}</span>
                  <div :class="[PILL_PAIR, event.isAllDay ? 'w-32' : 'w-54']">
                    <input v-model="event.startDate" type="date" :class="[PILL, PILL_DATE]" />
                    <input
                      v-if="!event.isAllDay"
                      v-model="event.startTime"
                      type="time"
                      :class="[PILL, PILL_TIME]"
                    />
                  </div>
                </div>
                <div :class="ROW">
                  <span :class="ICON_BLANK" />
                  <span class="flex-1">{{ __('Ends') }}</span>
                  <div :class="[PILL_PAIR, event.isAllDay ? 'w-32' : 'w-54']">
                    <input v-model="event.endDate" type="date" :class="[PILL, PILL_DATE]" />
                    <input
                      v-if="!event.isAllDay"
                      v-model="event.endTime"
                      type="time"
                      :class="[PILL, PILL_TIME]"
                    />
                  </div>
                </div>
                <div v-if="conflicts.length" class="flex gap-3 px-3.5 py-2.5">
                  <span :class="ICON_BLANK" />
                  <ConflictNote :conflicts="conflicts" class="min-w-0 flex-1" />
                </div>
                <button :class="ROW" @click="emit('toggleRepeat')">
                  <Repeat :class="ICON" />
                  <span class="shrink-0">{{ __('Repeat') }}</span>
                  <span :class="VALUE_LONG">{{ repeatValue }}</span>
                  <ChevronRight :class="CHEVRON" />
                </button>
              </div>

              <div :class="GROUP">
                <button :class="ROW" @click="screen = 'participants'">
                  <Users :class="ICON" />
                  <span class="flex-1">{{ __('Participants') }}</span>
                  <div v-if="participants.length" class="flex items-center pl-2">
                    <Avatar
                      v-for="participant in participants.slice(0, 3)"
                      :key="participant.email"
                      :image="participant.user_image"
                      :label="participant._name || participant.email"
                      size="sm"
                      class="-ml-2 ring-1 ring-outline-gray-2 first:ml-0"
                    />
                  </div>
                  <span :class="VALUE">{{ participants.length }}</span>
                  <ChevronRight :class="CHEVRON" />
                </button>
              </div>

              <div ref="locationsEl" :class="GROUP">
                <div :class="ROW">
                  <MeetIcon class="size-4 shrink-0 text-[#E54E17]" />
                  <template v-if="isNew && inviteRooms.length && (meetUrl || event.addMeetLink)">
                    <div class="min-w-0 flex-1">
                      <MeetRoomPicker
                        :label="roomChoiceLabel"
                        :url="meetUrl"
                        :rooms="inviteRooms"
                        size="sm"
                        @pick="emit('pickInviteRoom', $event)"
                      />
                    </div>
                    <Switch
                      :model-value="true"
                      :aria-label="__('Frappe Meet video call')"
                      @update:model-value="emit('setMeet', $event)"
                    />
                  </template>
                  <template v-else-if="meetUrl">
                    <span class="min-w-0 flex-1 truncate">{{ meetLinkDisplay }}</span>
                    <Button v-if="!isNew" :label="__('Join')" size="sm" @click="emit('joinMeet')" />
                    <Switch
                      v-if="isNew"
                      :model-value="true"
                      :aria-label="__('Frappe Meet video call')"
                      @update:model-value="emit('setMeet', $event)"
                    />
                  </template>
                  <template v-else>
                    <span class="flex-1">{{ __('Add Frappe Meet video call') }}</span>
                    <Switch
                      :model-value="event.addMeetLink"
                      :aria-label="__('Frappe Meet video call')"
                      @update:model-value="emit('setMeet', $event)"
                    />
                  </template>
                </div>
                <div v-for="(_, i) in event.locations" :key="i" :class="ROW">
                  <MapPin v-if="i === 0" :class="ICON" />
                  <span v-else :class="ICON_BLANK" />
                  <input
                    v-model="event.locations[i]"
                    :placeholder="__('Meeting location {0}', [i + 1])"
                    class="min-w-0 flex-1 border-0 bg-transparent p-0 text-p-base text-ink-gray-8 placeholder:text-ink-gray-4 focus:ring-0"
                  />
                  <button
                    class="shrink-0 text-ink-gray-4"
                    :aria-label="__('Remove location')"
                    @click="event.locations.splice(i, 1)"
                  >
                    <X class="size-4" />
                  </button>
                </div>
                <button v-if="canAddLocation" :class="ROW" @click="addLocation">
                  <MapPin v-if="!event.locations.length" :class="ICON" />
                  <span v-else :class="ICON_BLANK" />
                  <span class="flex-1 text-ink-gray-4">{{ __('Add location') }}</span>
                </button>
              </div>

              <div :class="GROUP">
                <button
                  v-for="(alert, i) in event.alerts"
                  :key="i"
                  :class="ROW"
                  @click="editingAlert = i"
                >
                  <Bell v-if="i === 0" :class="ICON" />
                  <span v-else :class="ICON_BLANK" />
                  <span class="min-w-0 flex-1 truncate">{{ formatAlertPhrase(alert) }}</span>
                  <ChevronRight :class="CHEVRON" />
                </button>
                <button v-if="event.alerts.length < 3" :class="ROW" @click="addAlert">
                  <Bell v-if="!event.alerts.length" :class="ICON" />
                  <span v-else :class="ICON_BLANK" />
                  <span class="flex-1 text-ink-gray-4">{{ __('Add alert') }}</span>
                </button>
              </div>

              <div :class="GROUP">
                <button
                  v-if="calendarOptions.length > 1"
                  :class="ROW"
                  @click="showCalendarSheet = true"
                >
                  <CalendarDays :class="ICON" />
                  <span class="shrink-0">{{ __('Calendar') }}</span>
                  <span :class="VALUE_LONG">{{
                    calendarOptions.find((option) => option.selected)?.label
                  }}</span>
                  <ChevronRight :class="CHEVRON" />
                </button>
                <button :class="ROW" @click="showAvailabilitySheet = true">
                  <Briefcase :class="ICON" />
                  <span class="flex-1">{{ __('Availability') }}</span>
                  <span :class="VALUE">{{ availabilityLabel }}</span>
                  <ChevronRight :class="CHEVRON" />
                </button>
                <button :class="ROW" @click="showVisibilitySheet = true">
                  <Eye :class="ICON" />
                  <span class="flex-1">{{ __('Visibility') }}</span>
                  <span :class="VALUE">{{ visibilityLabel }}</span>
                  <ChevronRight :class="CHEVRON" />
                </button>
              </div>

              <div :class="GROUP">
                <textarea
                  v-model="event.description"
                  rows="3"
                  :placeholder="__('Add description')"
                  class="w-full resize-none border-0 bg-transparent px-3.5 py-3 text-p-base text-ink-gray-8 placeholder:text-ink-gray-4 focus:ring-0"
                />
              </div>
            </div>
          </template>
          <template v-else>
            <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-1">
              <ParticipantSelector
                v-model="event.participants"
                :account="event.account"
                :display-participants="participants"
                label=""
                variant="inline"
              />
            </div>
          </template>
        </div>
      </Transition>
    </template>
  </div>

  <BottomSheet
    :open="editingAlert !== undefined"
    :title="__('Alert')"
    @update:open="(value: boolean) => !value && (editingAlert = undefined)"
  >
    <div v-if="editedAlert" class="px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
      <Dropdown :options="alertFieldOptions('action')" align="end">
        <button :class="SHEET_ROW">
          <span class="flex-1 text-left">{{ __('Type') }}</span>
          <span :class="VALUE">{{ labelOf(ALERT_ACTION_OPTIONS, editedAlert.action) }}</span>
          <ChevronDown :class="CHEVRON" />
        </button>
      </Dropdown>
      <Dropdown :options="alertFieldOptions('when')" align="end">
        <button :class="SHEET_ROW">
          <span class="flex-1 text-left">{{ __('When') }}</span>
          <span :class="VALUE">{{ labelOf(ALERT_WHEN_OPTIONS, alertWhen) }}</span>
          <ChevronDown :class="CHEVRON" />
        </button>
      </Dropdown>

      <template v-if="alertWhen === 'absolute'">
        <div :class="SHEET_ROW">
          <span class="flex-1">{{ __('Date') }}</span>
          <input
            :value="editedAlert.date"
            type="date"
            :class="[PILL, 'shrink-0']"
            @input="editAlert('date', ($event.target as HTMLInputElement).value)"
          />
        </div>
        <div :class="SHEET_ROW">
          <span class="flex-1">{{ __('Time') }}</span>
          <input
            :value="editedAlert.time"
            type="time"
            :class="[PILL, 'shrink-0']"
            @input="editAlert('time', ($event.target as HTMLInputElement).value)"
          />
        </div>
      </template>

      <template v-else>
        <div :class="SHEET_ROW">
          <span class="flex-1">{{ __('Offset') }}</span>
          <input
            :value="editedAlert.number"
            type="number"
            min="0"
            :class="[PILL, 'w-16 shrink-0 text-right']"
            @input="editAlert('number', Number(($event.target as HTMLInputElement).value))"
          />
        </div>
        <Dropdown :options="alertFieldOptions('unit')" align="end">
          <button :class="SHEET_ROW">
            <span class="flex-1 text-left">{{ __('Unit') }}</span>
            <span :class="VALUE">{{ labelOf(UNIT_OPTIONS, editedAlert.unit) }}</span>
            <ChevronDown :class="CHEVRON" />
          </button>
        </Dropdown>
        <Dropdown :options="alertFieldOptions('direction')" align="end">
          <button :class="SHEET_ROW">
            <span class="flex-1 text-left">{{ __('Timing') }}</span>
            <span :class="VALUE">{{ labelOf(DIRECTION_OPTIONS, editedAlert.direction) }}</span>
            <ChevronDown :class="CHEVRON" />
          </button>
        </Dropdown>
        <Dropdown :options="alertFieldOptions('relative_to')" align="end">
          <button :class="SHEET_ROW">
            <span class="flex-1 text-left">{{ __('Relative to') }}</span>
            <span :class="VALUE">{{ labelOf(RELATIVE_TO_OPTIONS, editedAlert.relative_to) }}</span>
            <ChevronDown :class="CHEVRON" />
          </button>
        </Dropdown>
      </template>

      <button
        class="w-full border-t border-outline-gray-1 py-3 text-left text-p-base text-ink-red-5"
        @click="removeEditedAlert"
      >
        {{ __('Remove alert') }}
      </button>
    </div>
  </BottomSheet>

  <AdaptiveDropdown
    v-model:open="showCalendarSheet"
    :title="__('Calendar')"
    :options="calendarOptions"
  />
  <AdaptiveDropdown
    v-model:open="showAvailabilitySheet"
    :title="__('Availability')"
    :options="availabilityOptions"
  />
  <AdaptiveDropdown
    v-model:open="showVisibilitySheet"
    :title="__('Visibility')"
    :options="visibilityOptions"
  />
</template>

<script setup lang="ts">
import { Avatar, BottomSheet, Button, Dropdown, Switch } from 'frappe-ui'
import {
  Bell,
  Briefcase,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  MapPin,
  Repeat,
  Users,
  X,
} from 'lucide-vue-next'
import { computed, h, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
import MeetRoomPicker from '@/apps/calendar/components/MeetRoomPicker.vue'
import MobileScreenHeader from '@/apps/calendar/components/mobile/MobileScreenHeader.vue'
import ParticipantSelector from '@/apps/calendar/components/ParticipantSelector.vue'
import { requestAlertPermission } from '@/apps/calendar/reminders'
import type { BusyCandidate } from '@/apps/calendar/utils/availability'
import { eventColor } from '@/apps/calendar/utils/color'
import dayjs from '@/apps/calendar/utils/dayjs'
import {
  ALERT_ACTION_OPTIONS,
  DIRECTION_OPTIONS,
  RELATIVE_TO_OPTIONS,
  UNIT_OPTIONS,
  VISIBILITY_OPTIONS,
} from '@/apps/calendar/utils/eventOptions'
import { formatAlertPhrase, getRepeatMessage, type EventAlert } from '@/apps/calendar/utils/format'
import { MeetIcon } from '@/apps/meet'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { useKeyboardInsets } from '@/platform/keyboard-insets'

const {
  event,
  isNew,
  participants,
  calendarChoices,
  conflicts = [],
} = defineProps<{
  event: any
  title: string
  isNew: boolean
  disableSave: boolean
  participants: any[]
  conflicts?: (BusyCandidate & { title?: string | null })[]
  calendarChoices: { label: string; value: string; color: string }[]
  meetUrl?: string
  meetLinkDisplay?: string
  inviteRooms: { room: string; title: string | null; meeting_url: string }[]
  roomChoiceLabel: string
}>()

const calendar = defineModel<string>('calendar')

const emit = defineEmits<{
  cancel: []
  save: []
  toggleRepeat: []
  setAllDay: [value: boolean]
  setAlerts: [alerts: any[]]
  joinMeet: []
  setMeet: [on: boolean]
  pickInviteRoom: [url: string | null]
}>()

const { height: viewportHeight, top: keyboardTop } = useKeyboardInsets()

const titleInput = useTemplateRef<HTMLInputElement[]>('titleInput')
onMounted(() => {
  const field = titleInput.value?.[0]
  if (!isNew || !event.title || !field) return
  field.focus()
  field.select()
})

const SCREENS = ['form', 'participants'] as const
const screen = ref<(typeof SCREENS)[number]>('form')

const leaveScreen = (event: MouseEvent) => {
  ;(event.currentTarget instanceof HTMLElement ? event.currentTarget : null)?.blur()
  if (screen.value === 'form') emit('cancel')
  else screen.value = 'form'
}

const GROUP = 'mx-4 mb-3 divide-y divide-outline-gray-1 overflow-hidden rounded-7 bg-surface-gray-1'
const ROW =
  'flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left text-p-base text-ink-gray-8'
const ICON = 'size-4 shrink-0 text-ink-gray-5'
const ICON_BLANK = 'size-4 shrink-0'
const CHEVRON = 'size-4 shrink-0 text-ink-gray-4'

const SHEET_ROW = 'flex w-full items-center gap-2 py-3 text-p-base text-ink-gray-8'
const VALUE = 'shrink-0 text-ink-gray-5'
const VALUE_LONG = 'min-w-0 flex-1 truncate text-right text-ink-gray-5'
const PILL_PAIR = 'flex shrink-0 items-center gap-2'
const PILL_DATE = 'min-w-0 flex-[3]'
const PILL_TIME = 'min-w-0 flex-[2]'
const PILL =
  'rounded-4 border-outline-gray-2 bg-surface-base px-2 py-1 text-p-sm tabular-nums text-ink-gray-8 focus:border-outline-gray-3 focus:ring-0 [&::-webkit-calendar-picker-indicator]:hidden'

const AVAILABILITY_OPTIONS = [
  { label: __('Busy'), value: 'Busy' },
  { label: __('Free'), value: 'Free' },
]

const availabilityLabel = computed(
  () => AVAILABILITY_OPTIONS.find((option) => option.value === event.free_busy_status)?.label ?? '',
)

const visibilityLabel = computed(
  () => VISIBILITY_OPTIONS.find((option) => option.value === event.privacy)?.label ?? '',
)

const asDropdownOptions = (
  options: { label: string; value: string }[],
  current: () => string,
  choose: (value: string) => void,
) =>
  options.map((option) => ({
    label: option.label,
    selected: current() === option.value,
    onClick: () => choose(option.value),
  }))

const calendarOptions = computed(() =>
  calendarChoices.map(({ label, value, color }) => ({
    label,
    icon: h('span', { class: 'grid place-items-center' }, [
      h('span', { class: 'size-2.5 rounded-full', style: { background: eventColor(color) } }),
    ]),
    selected: calendar.value === value,
    onClick: () => (calendar.value = value),
  })),
)

const availabilityOptions = computed(() =>
  asDropdownOptions(
    AVAILABILITY_OPTIONS,
    () => event.free_busy_status,
    (value) => (event.free_busy_status = value),
  ),
)

const visibilityOptions = computed(() =>
  asDropdownOptions(
    VISIBILITY_OPTIONS,
    () => event.privacy,
    (value) => (event.privacy = value),
  ),
)

const repeatValue = computed(() =>
  event.recurrence_rule?.frequency ? getRepeatMessage(event.recurrence_rule) : __('Never'),
)

const canAddLocation = computed(() => event.locations.length < 3)

const locationsEl = ref<HTMLElement | null>(null)

const addLocation = async () => {
  event.locations.push('')
  await nextTick()
  const inputs = locationsEl.value?.querySelectorAll('input')
  inputs?.[inputs.length - 1]?.focus()
}

const offsetAlert = (number: number, unit: string) => ({
  type: 'OffsetTrigger',
  action: 'Display',
  number,
  unit,
  direction: -1,
  relative_to: 'Start',
})

const absoluteAlert = () => ({
  type: 'AbsoluteTrigger',
  action: 'Display',
  date: dayjs(event.startDate).subtract(1, 'day').format('YYYY-MM-DD'),
  time: '09:00',
})

const ALERT_WHEN_OPTIONS = [
  { label: __('Relative'), value: 'relative' },
  { label: __('On date'), value: 'absolute' },
]

const editingAlert = ref<number | undefined>(undefined)

const editedAlert = ref<any>(null)

watch(
  () => (editingAlert.value === undefined ? null : event.alerts[editingAlert.value]),
  (alert) => alert && (editedAlert.value = alert),
  { immediate: true },
)

const editAlert = (field: string, value: string | number) => {
  const index = editingAlert.value
  if (index === undefined) return
  emit(
    'setAlerts',
    event.alerts.map((alert: EventAlert, i: number) =>
      i === index ? { ...alert, [field]: value } : alert,
    ),
  )
}

const alertWhen = computed(() =>
  editedAlert.value?.type === 'AbsoluteTrigger' ? 'absolute' : 'relative',
)

const labelOf = (options: { label: string; value: string | number }[], value: unknown) =>
  options.find((option) => option.value === value)?.label ?? ''

type AlertField = 'action' | 'when' | 'unit' | 'direction' | 'relative_to'

const ALERT_FIELDS: Record<
  AlertField,
  { options: { label: string; value: string | number }[]; current: () => unknown }
> = {
  action: { options: ALERT_ACTION_OPTIONS, current: () => editedAlert.value?.action },
  when: { options: ALERT_WHEN_OPTIONS, current: () => alertWhen.value },
  unit: { options: UNIT_OPTIONS, current: () => editedAlert.value?.unit },
  direction: { options: DIRECTION_OPTIONS, current: () => editedAlert.value?.direction },
  relative_to: { options: RELATIVE_TO_OPTIONS, current: () => editedAlert.value?.relative_to },
}

const alertFieldOptions = (field: AlertField) =>
  ALERT_FIELDS[field].options.map((option) => ({
    label: option.label,
    onClick: () => applyAlertField(field, option.value),
    slots:
      option.value === ALERT_FIELDS[field].current()
        ? { suffix: () => h(Check, { class: 'size-4 shrink-0 text-ink-gray-7' }) }
        : undefined,
  }))

const applyAlertField = (field: AlertField, value: string | number) => {
  const index = editingAlert.value
  if (index === undefined) return

  if (field === 'when') {
    if (value === alertWhen.value) return
    const action = editedAlert.value?.action
    const replacement = value === 'absolute' ? absoluteAlert() : offsetAlert(10, 'minutes')
    return emit(
      'setAlerts',
      event.alerts.map((alert: EventAlert, i: number) =>
        i === index ? { ...replacement, action: action ?? 'Display' } : alert,
      ),
    )
  }

  editAlert(field, field === 'direction' ? Number(value) : String(value))
}

const removeEditedAlert = () => {
  const index = editingAlert.value
  editingAlert.value = undefined
  if (index !== undefined)
    emit(
      'setAlerts',
      event.alerts.filter((_: unknown, i: number) => i !== index),
    )
}

const addAlert = () => {
  const index = event.alerts.length
  emit('setAlerts', [
    ...event.alerts,
    event.isAllDay ? absoluteAlert() : offsetAlert(10, 'minutes'),
  ])
  editingAlert.value = index
}

watch(
  () => event.alerts.length,
  (count: number, previous: number) => count > previous && requestAlertPermission(),
)

const showCalendarSheet = ref(false)
const showAvailabilitySheet = ref(false)
const showVisibilitySheet = ref(false)
</script>

<style scoped>
.screen-form-enter-active,
.screen-form-leave-active,
.screen-participants-enter-active,
.screen-participants-leave-active {
  transition: transform 200ms ease;
}
.screen-form-leave-active,
.screen-participants-leave-active {
  position: absolute;
  inset: 0;
}
.screen-form-enter-from,
.screen-form-leave-to {
  transform: translateX(-100%);
}
.screen-participants-enter-from,
.screen-participants-leave-to {
  transform: translateX(100%);
}
@media (prefers-reduced-motion: reduce) {
  .screen-form-enter-active,
  .screen-form-leave-active,
  .screen-participants-enter-active,
  .screen-participants-leave-active {
    transition: none;
  }
}
</style>
