<template>
  <div
    class="flex max-h-[min(var(--reka-popover-content-available-height),40rem)] w-[28rem] flex-col text-left"
  >
    <div class="flex shrink-0 items-center gap-2 px-4.5 pt-3">
      <TabButtons
        v-model="kind"
        :options="KINDS"
        variant="ghost"
        :aria-label="__('Kind')"
        class="-ms-1.5"
      />
      <span class="flex-1" />
      <Button variant="ghost" :tooltip="__('Close')" class="-me-2" @click="emit('close')">
        <span class="lucide-x icon size-3.5 text-ink-gray-7" aria-hidden="true" />
      </Button>
    </div>

    <div
      v-if="kind === 'leave'"
      class="flex min-h-0 flex-col gap-3 overflow-y-auto px-4.5 pb-4 pt-2.5"
    >
      <div ref="leaveTitle" class="-mx-2" />
      <div ref="leaveAside" class="-mb-3 flex flex-col gap-2 empty:hidden" />
      <DatesFirstLeave
        :range="leaveRange"
        :site
        brief
        :title-to="leaveTitle"
        :aside-to="leaveAside"
        :footer-to="leaveFooter"
        @saved="emit('saved')"
      >
        <template #date>
          <span class="lucide-calendar size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <QuickDates
            v-model:start="slot.date"
            v-model:end="slot.endDate"
            :field-class="DATE_FIELD"
          />
          <span class="flex-1" />
        </template>
      </DatesFirstLeave>
    </div>
    <template v-else>
      <div class="flex h-12 shrink-0 items-center px-4.5">
        <input
          ref="titleField"
          v-model="slot.title"
          type="text"
          class="h-7 min-w-0 flex-1 border-0 bg-transparent p-0 text-lg font-medium text-ink-gray-8 placeholder-ink-gray-4 focus:ring-0 focus-visible:outline-none"
          :aria-label="__('Title')"
          :placeholder="timeOff ? TIME_OFF : suggested || __('Untitled event')"
          @keydown.enter="saveOnEnter"
        />
      </div>
      <div class="shrink-0 border-t" />

      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto px-4.5 py-2">
        <div class="flex h-9 items-center gap-3">
          <span class="lucide-calendar size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <QuickDates
            v-model:start="slot.date"
            v-model:end="slot.endDate"
            :single="!slot.isAllDay && sameDay"
            :field-class="DATE_FIELD"
          />
          <span class="flex-1" />
          <label class="flex shrink-0 items-center gap-2 text-base text-ink-gray-7">
            <span>{{ ALL_DAY }}</span>
            <Switch v-model="slot.isAllDay" :aria-label="ALL_DAY" />
          </label>
        </div>
        <div v-if="!slot.isAllDay" class="flex h-9 items-center gap-3">
          <span class="lucide-clock size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <div class="-ms-2 flex items-center gap-1">
            <TimePicker
              :model-value="slot.startTime"
              :interval="30"
              format="h:mm A"
              variant="ghost"
              :aria-label="__('Starts')"
              :class="[TIME_FIELD, TIME_FIT]"
              @update:model-value="setStart"
            />
            <span class="text-ink-gray-5" aria-hidden="true">–</span>
            <TimePicker
              :model-value="slot.endTime"
              :interval="30"
              format="h:mm A"
              variant="ghost"
              :aria-label="__('Ends')"
              :class="[TIME_FIELD, TIME_FIT]"
              @update:model-value="setEnd"
            />
          </div>
        </div>

        <div v-if="!timeOff" class="flex gap-3">
          <span class="flex h-9 shrink-0 items-center">
            <span class="lucide-users size-4 text-ink-gray-5" aria-hidden="true" />
          </span>
          <ParticipantSelector
            v-model="guests"
            :account="store.accountId"
            :display-participants="listed"
            :excluded-emails="store.ownEmails"
            :invitee-status="inviteeStatus"
            :placeholder="__('Add guests')"
            label=""
            compact
            quiet
            class="min-w-0 flex-1 [&>:empty]:hidden [&>:first-child]:-ms-[9px] [&>:first-child]:flex [&>:first-child]:h-9 [&>:first-child]:items-center [&>:last-child]:!mt-0 [&>:last-child]:-mx-2 [&>:last-child]:max-h-36 [&>:last-child]:overflow-y-auto"
          />
        </div>

        <div v-if="!timeOff" class="flex h-9 items-center gap-3">
          <MeetIcon class="size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate text-base text-ink-gray-8">{{ MEET }}</span>
          <Switch :model-value="meetOn" :aria-label="MEET" @update:model-value="setMeet" />
        </div>

        <div v-if="options.length > 1" class="flex h-9 items-center">
          <FormSelect
            v-model="calendar"
            variant="ghost"
            :options
            :aria-label="__('Calendar')"
            class="-mx-[9px] min-w-0 flex-1 [&_.grid]:grid-cols-[minmax(0,1fr)]"
          >
            <template #item-prefix="{ item }">
              <span class="me-1 flex size-4 shrink-0 items-center justify-center">
                <CalendarColorDot :color="item.color" />
              </span>
            </template>
          </FormSelect>
        </div>
        <div v-else-if="picked" class="flex h-9 items-center gap-3">
          <span class="flex size-4 shrink-0 items-center justify-center">
            <CalendarColorDot :color="picked.color" />
          </span>
          <span class="min-w-0 flex-1 truncate text-base text-ink-gray-8">{{ picked.label }}</span>
        </div>
      </div>
    </template>

    <div class="flex shrink-0 items-center justify-end gap-3 border-t px-4.5 py-3">
      <Button
        v-if="kind !== 'leave'"
        variant="ghost"
        class="-ms-2 me-auto min-w-0 !shrink !justify-start [&>span]:min-w-0"
        :tooltip="MORE"
        :aria-label="MORE"
        @click="moreOptions"
      >
        <span class="flex min-w-0 items-center gap-1.5 text-base text-ink-gray-6">
          <span
            class="lucide-sliders-horizontal me-1.5 size-4 shrink-0 text-ink-gray-5"
            aria-hidden="true"
          />
          <span class="flex h-[1lh] min-w-0 flex-wrap overflow-hidden">
            <span v-for="(text, index) in facts" :key="text" class="whitespace-nowrap">
              <span v-if="index" class="mx-1.5 text-ink-gray-4" aria-hidden="true">·</span>
              <span>{{ text }}</span>
            </span>
          </span>
          <span class="lucide-chevron-right size-3.5 shrink-0 text-ink-gray-5" aria-hidden="true" />
        </span>
      </Button>
      <div v-show="kind === 'leave'" ref="leaveFooter" class="flex shrink-0" />
      <Button
        v-if="kind !== 'leave'"
        variant="solid"
        :label="primaryLabel"
        :loading="saving"
        class="shrink-0"
        @click="primary"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, Switch, TabButtons, TimePicker, toast } from 'frappe-ui'
import { computed, effectScope, onScopeDispose, provide, ref, useTemplateRef, watch } from 'vue'

import { api, useMutation } from '@/api'
import CalendarColorDot from '@/apps/calendar/components/CalendarColorDot.vue'
import DatesFirstLeave from '@/apps/calendar/components/DatesFirst/DatesFirstLeave.vue'
import { useFormCalendar } from '@/apps/calendar/components/DatesFirst/formCalendar'
import FormSelect from '@/apps/calendar/components/DatesFirst/FormSelect.vue'
import type { Kind } from '@/apps/calendar/components/DatesFirst/kinds'
import ParticipantSelector from '@/apps/calendar/components/ParticipantSelector.vue'
import QuickDates from '@/apps/calendar/components/QuickDates.vue'
import { useInviteeStatus } from '@/apps/calendar/composables/useAvailability'
import { useDraftSaved } from '@/apps/calendar/composables/useDraftSaved'
import { useEventMeet } from '@/apps/calendar/composables/useEventMeet'
import { useFrappeSite } from '@/apps/calendar/composables/useFrappeSite'
import {
  LEAVE_APPLICATION,
  useLeaveApplication,
} from '@/apps/calendar/composables/useLeaveApplication'
import type { QuickSlot } from '@/apps/calendar/composables/useQuickCreate'
import { userStore } from '@/apps/calendar/stores/user'
import { defaultFreeBusy, formSpan } from '@/apps/calendar/utils/availability'
import {
  defaultAlert,
  formEventFields,
  type FormParticipant,
} from '@/apps/calendar/utils/eventWrite'
import {
  newEventForm,
  organizerSeat,
  pairTitle,
  type NewEventDraft,
} from '@/apps/calendar/utils/newEventDraft'
import { adjustScheduleEndTime, adjustScheduleStartTime } from '@/apps/calendar/utils/scheduleTime'
import { timeOffInput } from '@/apps/calendar/utils/timeOff'
import { MeetIcon } from '@/apps/meet'
import { refusalText } from '@/platform/feedback'
import { useFrappeAccount } from '@/platform/frappe-account'
import { translate as __ } from '@/platform/translation'

const slot = defineModel<QuickSlot>({ required: true })
const emit = defineEmits<{
  saved: []
  close: []
  more: [extras: Pick<NewEventDraft, 'participants' | 'meet'> & { kind: Kind }]
}>()

const ALL_DAY = __('All day')
const MORE = __('More options')
const TIME_OFF = __('Time off')

const { connectedAs } = useFrappeAccount()
const KINDS = computed(() => [
  { label: __('Event'), value: 'event' as const },
  { label: TIME_OFF, value: 'time-off' as const },
  ...(connectedAs.value ? [{ label: __('Leave'), value: 'leave' as const }] : []),
])
const kind = computed({
  get: () => slot.value.kind,
  set: (value: string | number) => {
    const picked = KINDS.value.find((option) => option.value === value)
    if (picked) slot.value.kind = picked.value
  },
})
const timeOff = computed(() => kind.value === 'time-off')

const site = useFrappeSite()
const leaveTitle = useTemplateRef<HTMLElement>('leaveTitle')
const leaveAside = useTemplateRef<HTMLElement>('leaveAside')
const leaveFooter = useTemplateRef<HTMLElement>('leaveFooter')
const leaveRange = computed(() => ({ first: slot.value.date, last: slot.value.endDate }))
const leave = useLeaveApplication(() => (kind.value === 'leave' ? leaveRange.value : null))
provide(LEAVE_APPLICATION, leave)
watch(
  () => leave.fields.leaveType,
  (type) => (slot.value.leaveType = type),
  { immediate: true },
)
const TIME_FIELD =
  'w-20 [&_input]:pe-2 [&_[data-slot=chevron]]:hidden [&:hover_input]:bg-surface-gray-2 [&_input:focus]:bg-surface-gray-2'
const TIME_FIT = '!w-auto [&_input]:!w-auto [&_input]:[field-sizing:content]'
const DATE_FIELD = `${TIME_FIELD} ${TIME_FIT}`
const MEET = __('Meet video call')

const titleField = useTemplateRef('titleField')
watch(
  [titleField, kind],
  ([field]) => {
    if (!slot.value.title) field?.focus()
  },
  { flush: 'post' },
)

const store = userStore()
const { calendar, options, calendarId, picked } = useFormCalendar(
  () => store.accountId,
  slot.value.calendar,
)
watch(
  [calendar, picked],
  () => {
    slot.value.calendar = calendar.value
    slot.value.color = picked.value?.color
  },
  { immediate: true },
)

const times = computed(() => ({
  isAllDay: slot.value.isAllDay,
  startDate: slot.value.date,
  endDate: slot.value.endDate,
  startTime: slot.value.startTime,
  endTime: slot.value.endTime,
}))
const sameDay = computed(() => slot.value.date === slot.value.endDate)
watch(
  () => slot.value.isAllDay || kind.value === 'leave',
  (whole) => {
    if (!whole) slot.value.endDate = slot.value.date
  },
)
watch(sameDay, (same) => {
  if (same) slot.value.endTime = adjustScheduleEndTime(slot.value.startTime, slot.value.endTime)
})
const setStart = (time: string) => {
  if (sameDay.value) slot.value.endTime = adjustScheduleEndTime(time, slot.value.endTime)
  slot.value.startTime = time
}
const setEnd = (time: string) => {
  if (sameDay.value) slot.value.startTime = adjustScheduleStartTime(slot.value.startTime, time)
  slot.value.endTime = time
}

const guests = ref<FormParticipant[]>([])
const listed = computed(() => {
  const mine = store.organizerIdentity
  return mine && guests.value.length
    ? [{ ...organizerSeat(mine, store.userResource.data), isOrganizer: true }, ...guests.value]
    : undefined
})
const suggested = computed(() => {
  const mine = store.organizerIdentity
  return mine ? pairTitle(organizerSeat(mine, store.userResource.data), guests.value) : ''
})
watch(suggested, (title) => (slot.value.suggested = title), { immediate: true })
const inviteeStatus = useInviteeStatus({
  span: () => formSpan(times.value),
  account: () => store.accountId,
  uid: () => undefined,
  emails: () => guests.value.map((guest) => guest.email),
  ownEmails: () => (store.participantIdentities.data ?? []).map((own) => own.email),
})

const writes = effectScope(true)
let keeping = false
onScopeDispose(() => {
  if (!keeping) writes.stop()
})

const {
  meetOn,
  setMeet,
  mintMeetLink,
  newEventLink,
  choice: meetChoice,
} = writes.run(() =>
  useEventMeet({
    account: () => store.accountId,
    title: () => slot.value.title,
    invited: () => guests.value.length > 0,
  }),
)!

const facts = computed(() =>
  timeOff.value
    ? [__('Does not repeat')]
    : [__('Does not repeat'), slot.value.isAllDay ? __('Free') : __('Busy'), __('Public')],
)

const moreOptions = () =>
  emit('more', {
    kind: kind.value,
    participants: guests.value.map((guest) => ({
      email: guest.email,
      name: typeof guest._name === 'string' ? guest._name : undefined,
      image: typeof guest.user_image === 'string' ? guest.user_image : undefined,
    })),
    meet: meetChoice(),
  })

const create = writes.run(() => useMutation(api.calendar.events.create, { silent: true }))!
const saving = ref(false)

async function eventInput(draft: boolean) {
  const organizer = store.organizerIdentity
  if (!organizer) return undefined
  const { title, isAllDay, date } = slot.value
  const fields = {
    times: times.value,
    title,
    organizer,
    user: store.userResource.data,
    calendarId: calendarId.value,
    guests: [...guests.value],
    locations: [],
    alerts: [defaultAlert(isAllDay, date)],
    freeBusy: defaultFreeBusy(isAllDay),
    privacy: 'Public',
  }
  const account = store.accountId
  await mintMeetLink()
  const form = newEventForm({ ...fields, meeting: newEventLink() })
  return {
    account,
    ...formEventFields(form, { scope: 'series' }),
    draft,
    send_scheduling_messages: !draft && fields.guests.length > 0,
  }
}

async function save() {
  if (saving.value || !store.organizerIdentity) return
  saving.value = true
  const sending = eventInput(false).then((input) => input && create.run(input))
  await sent(sending, { loading: __('Creating event…'), success: __('Event created') })
}

const typed = computed(
  () => kind.value === 'event' && (slot.value.title.trim() !== '' || guests.value.length > 0),
)

const draftSaved = useDraftSaved()

function keepAsDraft(): Promise<boolean> | undefined {
  if (saving.value || !typed.value || !store.organizerIdentity) return undefined
  saving.value = true
  keeping = true
  const kept = draftSaved(
    store.accountId,
    eventInput(true).then((input) => input && create.run(input)),
  )
  void kept.finally(() => writes.stop())
  return kept
}

defineExpose({ keepAsDraft })

async function sent(sending: Promise<unknown>, words: { loading: string; success: string }) {
  toast.promise(sending, {
    ...words,
    error: (error: unknown) => refusalText(error, __('Could not save the event')),
  })
  const made = await sending.then(
    () => true,
    () => false,
  )
  if (made) emit('saved')
  else saving.value = false
}

async function saveTimeOff() {
  if (saving.value) return
  saving.value = true
  const form = {
    ...times.value,
    title: slot.value.title.trim() || TIME_OFF,
    recurrence_rule: {},
    privacy: 'Public',
  }
  await sent(create.run(timeOffInput(store.accountId, form, calendarId.value, TIME_OFF)), {
    loading: __('Adding time off…'),
    success: __('Time off added'),
  })
}

const primaryLabel = computed(() => {
  if (timeOff.value) return __('Save')
  return guests.value.length ? __('Send invites') : __('Create')
})
const primary = () => {
  if (kind.value === 'leave') return undefined
  return timeOff.value ? saveTimeOff() : save()
}

const saveOnEnter = (event: KeyboardEvent) => {
  if (event.isComposing) return
  event.preventDefault()
  void primary()
}
</script>
