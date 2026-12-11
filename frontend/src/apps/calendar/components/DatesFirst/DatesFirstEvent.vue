<template>
  <div class="flex flex-col gap-4">
    <Teleport defer :to="asideTo ?? 'body'" :disabled="!asideTo || !active">
      <ConflictNote v-if="!problem" :conflicts="conflicts" :dated="range.first !== range.last" />
    </Teleport>
    <Teleport defer :to="titleTo ?? 'body'" :disabled="!titleTo || !active">
      <FormControl
        v-model="form.title"
        :label="__('Title')"
        :placeholder="__('Untitled event')"
        :autofocus="!touch && !editing"
      />
    </Teleport>

    <!-- On a phone the guests are a card of their own that opens their own screen, the field and
         its list there having the whole page. -->
    <template v-if="touch && subpage">
      <button
        type="button"
        class="flex h-10 items-center gap-3 rounded-7 border border-outline-gray-2 px-3.5 text-left transition-colors active:bg-surface-gray-1"
        @click="subpage.open(GUESTS)"
      >
        <span class="lucide-users size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate text-base font-medium text-ink-gray-8">
          {{ GUESTS }}
        </span>
        <span v-if="shownGuests.length" class="flex -space-x-1.5">
          <Avatar
            v-for="face in guestFaces"
            :key="face.email"
            :image="face.image"
            :label="face.label"
            size="sm"
            class="ring-2 ring-[var(--surface-base,#fff)]"
          />
        </span>
        <span v-if="shownGuests.length" class="text-sm text-ink-gray-5">
          {{ shownGuests.length }}
        </span>
        <span class="lucide-chevron-right size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
      </button>
      <Teleport defer :to="subpage.target.value ?? 'body'" :disabled="!subpage.target.value">
        <ParticipantSelector
          v-if="subpage.shown.value === GUESTS"
          v-model="guests"
          :account="account"
          :display-participants="listed"
          :excluded-emails="ownAddresses()"
          :invitee-status="inviteeStatus"
          :placeholder="__('Add people by name or email')"
          label=""
          variant="inline"
        />
      </Teleport>
    </template>
    <SectionCard v-else icon="lucide-users" :title="GUESTS">
      <template #actions>
        <!-- As wide as the field's end padding and chevron, so the count sits over them and the ✕s.
             It counts the rows listed, the organiser's included. -->
        <span class="w-8 shrink-0 text-center text-sm text-ink-gray-5">
          {{ (listed ?? guests).length }}
        </span>
      </template>
      <!-- A long list scrolls under the field and stops short of the card's lower edge. -->
      <div class="p-3.5">
        <ParticipantSelector
          v-model="guests"
          :account="account"
          :display-participants="listed"
          :excluded-emails="ownAddresses()"
          :invitee-status="inviteeStatus"
          :placeholder="__('Add people by name or email')"
          label=""
          compact
          class="[&>:empty]:hidden [&>:last-child]:-me-3.5 [&>:last-child]:max-h-60 [&>:last-child]:overflow-y-auto [&>:last-child]:pe-3.5"
        />
      </div>
    </SectionCard>

    <SectionCard icon="lucide-globe" :title="__('Call and place')">
      <div class="flex flex-col px-3.5 py-1.5">
        <!-- Once the event has its call there is nothing left to pick: the row names the call
             under its label and joins it. -->
        <div class="flex items-center gap-3" :class="keptMeet ? 'py-1.5' : 'h-9'">
          <!-- The logo sits on the label's line, and the address under the label. -->
          <div class="flex min-w-0 flex-1 flex-col">
            <div class="flex items-center gap-3">
              <MeetIcon class="size-4 shrink-0 text-[#E54E17]" aria-hidden="true" />
              <span class="text-base text-ink-gray-7">{{ __('Meet video call') }}</span>
            </div>
            <div v-if="keptMeet" class="flex min-w-0 items-center gap-1 ps-7">
              <a
                :href="meetUrl"
                target="_blank"
                rel="noopener"
                class="truncate text-sm text-ink-gray-5 hover:underline"
              >
                {{ meetUrl.replace(/^https?:\/\//, '') }}
              </a>
              <button
                type="button"
                class="shrink-0 rounded-4 p-0.5 text-ink-gray-5 hover:text-ink-gray-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
                :aria-label="__('Copy link')"
                @click="copyMeetLink"
              >
                <span class="lucide-copy block size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <Button v-if="keptMeet" :label="__('Join')" class="shrink-0" @click="joinMeet" />
          <Switch
            v-else
            :model-value="meetOn"
            :aria-label="__('Meet video call')"
            @update:model-value="setMeet"
          />
        </div>
        <div v-if="meetOn && !editing" class="flex h-9 items-center gap-3">
          <span class="lucide-link-2 size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <span class="flex-1 text-base text-ink-gray-7">{{ __('Link') }}</span>
          <div class="-me-2 flex min-w-0 shrink">
            <MeetRoomPicker
              :label="meetAddress(meetUrl) || __('New for this event')"
              :url="meetUrl"
              :rooms="defaultInvite.data?.rooms ?? []"
              @pick="pickRoom"
            />
          </div>
        </div>
        <EventLocations v-model="locations" />
      </div>
    </SectionCard>

    <!-- On the phone the page scrolls and the closed summary has no room for the calendar's name,
         so the options stay open there. -->
    <SectionCard
      v-model:open="showOptions"
      icon="lucide-sliders-horizontal"
      :title="__('Options')"
      :collapsible="!touch"
    >
      <template #summary>
        <span class="min-w-0 truncate">{{ labelOf(calendarOptions, calendar) }}</span>
        <span class="shrink-0 whitespace-pre"> · {{ optionsSummary }}</span>
      </template>
      <template #closed-icon>
        <span
          class="size-2.5 rounded-full"
          :style="{ background: eventColor(colorOf(calendar)) }"
          aria-hidden="true"
        />
      </template>
      <!-- Each Select is pulled out by its own padding and 1px border (9px), so its chevron sits
           under the header's. -->
      <dl class="flex flex-col px-3.5 py-1.5">
        <div v-if="calendarOptions.length" class="flex h-9 items-center gap-3">
          <span class="lucide-calendar-days size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <dt class="flex-1 whitespace-nowrap text-base text-ink-gray-7">{{ __('Calendar') }}</dt>
          <dd class="-me-[9px] flex min-w-0 shrink items-center">
            <FormSelect
              v-model="calendar"
              variant="ghost"
              :options="calendarOptions"
              :aria-label="__('Calendar')"
              class="w-auto min-w-0 max-w-48 [&_.grid]:grid-cols-[minmax(0,1fr)]"
            >
              <template #item-prefix="{ item }">
                <span
                  class="size-2.5 shrink-0 rounded-full"
                  :style="{ background: eventColor(colorOf(item.value)) }"
                />
              </template>
            </FormSelect>
          </dd>
        </div>
        <div v-for="row in OPTION_ROWS" :key="row.label" class="flex h-9 items-center gap-3">
          <span :class="[row.icon, 'size-4 shrink-0 text-ink-gray-5']" aria-hidden="true" />
          <dt class="flex-1 whitespace-nowrap text-base text-ink-gray-7">{{ row.label }}</dt>
          <dd class="-me-[9px] flex min-w-0 shrink items-center">
            <FormSelect
              :model-value="row.value.value"
              variant="ghost"
              :options="row.options.value"
              :aria-label="row.label"
              class="w-auto min-w-0"
              @update:model-value="row.set"
            />
          </dd>
        </div>
        <EventAlerts v-model="alerts" :is-all-day="when.isAllDay" :start-date="range.first" />
      </dl>
    </SectionCard>

    <FormControl
      v-model="form.description"
      type="textarea"
      :label="__('Description')"
      :placeholder="__('Add notes, links or an agenda')"
      :rows="3"
    />

    <Teleport defer :to="footerTo ?? 'body'" :disabled="!footerTo || !active">
      <Button
        v-if="touch"
        variant="solid"
        size="md"
        :label="saveLabel === SEND_INVITES ? __('Send') : saveLabel"
        :disabled="problem || noIdentity || unchanged"
        :loading="busy === 'send'"
        class="w-full"
        @click="save(false)"
      />
      <!-- With no identity to organise from, the buttons are off and hovering them says why. -->
      <Tooltip v-else :text="NO_IDENTITY" :disabled="!noIdentity">
        <div class="ml-auto flex gap-2">
          <Button
            v-if="!editing || editing.isDraft"
            variant="subtle"
            :label="__('Save draft')"
            :disabled="problem || noIdentity || unchanged"
            :loading="busy === 'draft'"
            @click="save(true)"
          />
          <Button
            variant="solid"
            :label="saveLabel"
            :disabled="problem || noIdentity || unchanged"
            :loading="busy === 'send'"
            class="min-w-16"
            @click="save(false)"
          />
        </div>
      </Tooltip>
    </Teleport>
    <template v-if="updating">
      <RecurringScopeModal
        v-model="updating.askScope.value"
        v-bind="updating.scopeModal.value"
        @confirm="updating.pickScope"
      />
      <AdaptiveDialog
        v-model:open="updating.askNotify.value"
        v-bind="updating.NOTIFY_MODAL"
        :actions="notifyActions(updating.submit, isMobile)"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { Avatar, Button, FormControl, Switch, toast, Tooltip } from 'frappe-ui'
import { computed, inject, reactive, ref, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
import { alertKey, alertPresets } from '@/apps/calendar/components/DatesFirst/alertPresets'
import EventAlerts from '@/apps/calendar/components/DatesFirst/EventAlerts.vue'
import EventLocations from '@/apps/calendar/components/DatesFirst/EventLocations.vue'
import FormSelect from '@/apps/calendar/components/DatesFirst/FormSelect.vue'
import type { When } from '@/apps/calendar/components/DatesFirst/kinds'
import SectionCard from '@/apps/calendar/components/DatesFirst/SectionCard.vue'
import { FORM_SUBPAGE } from '@/apps/calendar/components/DatesFirst/subpage'
import {
  useEventUpdate,
  type EditedEvent,
} from '@/apps/calendar/components/DatesFirst/useEventUpdate'
import MeetRoomPicker from '@/apps/calendar/components/MeetRoomPicker.vue'
import RecurringScopeModal from '@/apps/calendar/components/Modals/RecurringScopeModal.vue'
import ParticipantSelector from '@/apps/calendar/components/ParticipantSelector.vue'
import { useAvailability, useInviteeStatus } from '@/apps/calendar/composables/useAvailability'
import { userStore } from '@/apps/calendar/stores/user'
import { getMeetUrl } from '@/apps/calendar/utils'
import { defaultFreeBusy, formSpan } from '@/apps/calendar/utils/availability'
import { defaultCalendar, destinationOptions } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
import { endsBeforeStart, type DayRange } from '@/apps/calendar/utils/dayRange'
import { VISIBILITY_OPTIONS } from '@/apps/calendar/utils/eventOptions'
import {
  defaultAlert,
  formEventFields,
  parseAlert,
  type EventForm,
  type FormAlert,
  type FormParticipant,
} from '@/apps/calendar/utils/eventWrite'
import { formatAlertPhrase } from '@/apps/calendar/utils/format'
import {
  draftGuests,
  seatOrganizer,
  withoutReader,
  type CreatedEvent,
  type NewEventDraft,
} from '@/apps/calendar/utils/newEventDraft'
import { notifyActions } from '@/apps/calendar/utils/notifyActions'
import { MeetIcon } from '@/apps/meet'
import { confirm } from '@/platform/feedback'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const {
  range,
  when,
  touch = false,
  footerTo = null,
  asideTo = null,
  titleTo = null,
  active = true,
  editing = null,
  draft,
  askBeforeLeaving,
  createdAction,
} = defineProps<{
  range: DayRange
  when: When
  touch?: boolean
  footerTo?: HTMLElement | null
  asideTo?: HTMLElement | null
  /** Where the title goes, when the form puts it before the days, as on a phone. */
  titleTo?: HTMLElement | null
  active?: boolean
  /** The event being edited; none for a new one. */
  editing?: EditedEvent | null
  /** What a new event starts with, when it is made from somewhere else, such as a mail. */
  draft?: NewEventDraft
  /** Closing with something written asks first, rather than keeping a draft unasked. */
  askBeforeLeaving?: boolean
  /** Offered on the toast of a newly created event. */
  createdAction?: (created: CreatedEvent) => { label: string; onClick: () => void }
}>()
const emit = defineEmits<{ saved: []; created: [event: CreatedEvent] }>()

// Beside "Save draft" the main button says what it does, not "Save" again: it creates the event,
// publishes a draft, or sends the invites. Only an event already published is plainly saved.
const SEND_INVITES = __('Send invites')
const saveLabel = computed(() => {
  if (editing && !editing.isDraft) return __('Save')
  if (guests.value.length) return SEND_INVITES
  return editing ? __('Publish') : __('Create')
})

const store = userStore()
const account = computed(() => editing?.account ?? store.accountId)
const form = reactive({ title: '', description: '', privacy: 'Public' })
const guests = ref<FormParticipant[]>([])

const GUESTS = __('Guests')
const subpage = inject(FORM_SUBPAGE, null)
// The rows the list shows, the organiser's included, as the card counts them.
const shownGuests = computed(() => listed.value ?? guests.value)
const guestFaces = computed(() =>
  shownGuests.value.slice(0, 3).map((person) => ({
    email: person.email,
    image: typeof person.user_image === 'string' ? person.user_image : undefined,
    label: typeof person._name === 'string' && person._name ? person._name : person.email,
  })),
)

const times = computed(() => ({
  isAllDay: when.isAllDay,
  startDate: range.first,
  endDate: range.last,
  startTime: when.startTime,
  endTime: when.endTime,
}))
const problem = computed(() => endsBeforeStart(range, when))

const ownAddresses = () =>
  [...(store.identities.data ?? []), ...(store.participantIdentities.data ?? [])].map(
    (identity) => identity.email,
  )
const identity = computed(() => store.organizerIdentity)
if (draft) {
  form.title = draft.title ?? ''
  guests.value = withoutReader(draftGuests(draft), ownAddresses())
}
const noIdentity = computed(() => !editing && !identity.value)
const NO_IDENTITY = __(
  "No identity to organize the event. Add a participant identity in Calendar Settings whose email is also one of the account's mail identities.",
)

const { conflicts } = useAvailability({
  span: () => formSpan(times.value),
  account: () => account.value,
  uid: () => editing?.uid,
  calendars: () => store.calendars.data,
  ownEmails: ownAddresses,
})
const inviteeStatus = useInviteeStatus({
  span: () => formSpan(times.value),
  account: () => account.value,
  uid: () => editing?.uid,
  emails: () => guests.value.map((guest) => guest.email),
  ownEmails: () => (store.participantIdentities.data ?? []).map((own) => own.email),
})

// Meet: the remembered room goes in from the start; "New for this event" mints one on save.
const defaultInvite = useQuery(api.meet.rooms.defaultInvite, () => (editing ? false : {}))
const rememberRoom = useMutation(api.meet.rooms.setDefaultInvite)
const createMeetLink = useMutation(api.meet.rooms.createLink, { silent: true })
const minted = ref<string | null>(null)
const mintMeetLink = async () => {
  if (!addMeetLink.value || minted.value) return
  minted.value = (
    await createMeetLink.run({ account: account.value, title: form.title.trim() })
  ).meeting_url
}
const meetLink = ref<string | null | undefined>(undefined)
const addMeetLink = ref(false)
// The room's full address is what is saved, so the link works from a guest's mail; the form
// shows and opens it as a path on this site.
const meetHref = computed(
  () => (meetLink.value === undefined ? defaultInvite.data?.meeting_url : meetLink.value) || '',
)
const meetUrl = computed(() => getMeetUrl(meetHref.value) || meetHref.value)
const locations = ref<string[]>([])

const meetOn = computed(() => !!meetUrl.value || addMeetLink.value)

const setMeet = (on: boolean) => {
  addMeetLink.value = false
  meetLink.value = on ? defaultInvite.data?.meeting_url || null : null
  if (on && !meetLink.value) addMeetLink.value = true
}
const meetAddress = (url: string) => url.match(/\/meet\/[^/?#]+/)?.[0].slice(1)
const pickRoom = (url: string | null) => {
  if (url === null) {
    meetLink.value = null
    addMeetLink.value = true
    void rememberRoom.run({ room: null }).catch(() => {})
    return
  }
  const room = defaultInvite.data?.rooms.find((option) => option.meeting_url === url)
  meetLink.value = url
  addMeetLink.value = false
  if (room) void rememberRoom.run({ room: room.room }).catch(() => {})
}

// Alerts follow All day and the first day until someone changes them.
const chosenAlerts = ref<FormAlert[] | null>(null)
// An event saved with no alerts of its own follows the account's, until someone picks some.
const followsDefaults = ref(false)
const alerts = computed({
  get: () => chosenAlerts.value ?? [defaultAlert(when.isAllDay, range.first)],
  set: (picked: FormAlert[]) => {
    chosenAlerts.value = picked
    followsDefaults.value = false
  },
})

const AVAILABILITY_OPTIONS = [
  { label: __('Busy'), value: 'Busy' },
  { label: __('Free'), value: 'Free' },
]
const chosenFreeBusy = ref<string | null>(null)
const freeBusy = computed(() => chosenFreeBusy.value ?? defaultFreeBusy(when.isAllDay))

const OPTION_ROWS = [
  {
    icon: 'lucide-briefcase',
    label: __('Availability'),
    value: freeBusy,
    options: computed(() => AVAILABILITY_OPTIONS),
    set: (value: unknown) => (chosenFreeBusy.value = String(value)),
  },
  {
    icon: 'lucide-eye',
    label: __('Visibility'),
    value: computed(() => form.privacy),
    options: computed(() => VISIBILITY_OPTIONS),
    set: (value: unknown) => (form.privacy = String(value)),
  },
]

const calendar = ref('')
const calendarOptions = computed(() =>
  destinationOptions(store.calendarOptions, calendar.value).filter(
    (option) => option.account === account.value,
  ),
)
const showOptions = ref(false)
// Closed, the Options card reads back what is set: the calendar first, after its colour dot,
// and only its name is cut short.
const labelOf = (options: { label: string; value: unknown }[], value: unknown) =>
  options.find((option) => option.value === value)?.label
const alertLabel = (item: FormAlert) =>
  alertPresets(when.isAllDay, range.first).find(
    ([preset]) => alertKey(preset) === alertKey(item),
  )?.[2] ?? formatAlertPhrase(item)
const optionsSummary = computed(() =>
  [
    labelOf(AVAILABILITY_OPTIONS, freeBusy.value),
    labelOf(VISIBILITY_OPTIONS, form.privacy),
    alerts.value.length
      ? alerts.value.length > 1
        ? __('{0} alerts', [alerts.value.length])
        : alertLabel(alerts.value[0])
      : __('No alert'),
  ]
    .filter(Boolean)
    .join(' · '),
)
const colorOf = (value: unknown) =>
  calendarOptions.value.find((option) => option.value === value)?.color
watch(
  () => store.calendars.data,
  (calendars) => {
    const fallback = defaultCalendar(calendars)
    if (!calendar.value && fallback) calendar.value = `${account.value}|${fallback.id}`
  },
  { immediate: true },
)

const eventForm = (): EventForm => {
  if (editing) return editedForm()
  const meeting = addMeetLink.value ? (minted.value ?? '') : meetHref.value
  const organizer = identity.value
  const user = store.userResource.data
  const participants = organizer
    ? seatOrganizer(guests.value, {
        email: organizer.email,
        user_image: user?.user_image,
        _name: organizer._name || user?.full_name,
        participation_status: 'ACCEPTED',
      })
    : guests.value
  return {
    ...times.value,
    title: form.title.trim(),
    organizer: organizer?.email,
    calendar_ids: [calendar.value.split('|')[1]].filter((id): id is string => !!id),
    recurrence_rule: when.recurrence_rule,
    privacy: form.privacy,
    free_busy_status: freeBusy.value,
    description: form.description,
    locations: locations.value.map((place) => place.trim()).filter(Boolean),
    links: meeting ? [{ href: meeting, content_type: 'text/html' }] : [],
    participants,
    alerts: alerts.value,
  }
}

const create = useMutation(api.calendar.events.create, { silent: true })
const saving = ref<'draft' | 'send' | null>(null)

// Editing: the form opens on the event as it is, and saving writes only what changed.
const sameEmail = (a?: string, b?: string) => !!a && a.toLowerCase() === b?.toLowerCase()
const editedForm = (): EventForm => {
  const event = editing as EditedEvent
  const organizer = event.participants?.find((person) =>
    sameEmail(person.email, event.organizer),
  ) ?? { email: event.organizer ?? '' }
  const seated = event.organizer && (guests.value.length || event.participants?.length)
  return {
    ...times.value,
    title: form.title.trim(),
    organizer: event.organizer,
    calendar_ids: [calendar.value.split('|')[1]].filter((id): id is string => !!id),
    recurrence_rule: when.recurrence_rule,
    privacy: form.privacy,
    free_busy_status: freeBusy.value,
    description: form.description,
    locations: locations.value.map((place) => place.trim()).filter(Boolean),
    links: [
      ...(event.links ?? []),
      ...(addMeetLink.value && minted.value
        ? [{ href: minted.value, content_type: 'text/html' }]
        : []),
    ],
    participants: seated ? seatOrganizer(guests.value, organizer) : guests.value,
    alerts: alerts.value,
    followsDefaults: followsDefaults.value,
  }
}
const meetIn = (event: EditedEvent) =>
  (event.links ?? [])
    .map((link) => link.href)
    .find((href): href is string => typeof href === 'string' && href.includes('/meet/')) ??
  event.description?.match(/https?:\/\/\S+\/meet\/[a-zA-Z0-9-]+|\/meet\/[a-zA-Z0-9-]+/)?.[0] ??
  null
if (editing) {
  form.title = editing.title ?? ''
  form.description = editing.description ?? ''
  form.privacy = editing.privacy || 'Public'
  guests.value = (editing.participants ?? []).filter(
    (person) => !sameEmail(person.email, editing.organizer),
  )
  locations.value = (editing.locations ?? []).flatMap((place) => place._name || [])
  meetLink.value = meetIn(editing)
  chosenAlerts.value = (editing.alerts ?? []).map(parseAlert)
  followsDefaults.value = !!editing.use_default_alerts && !editing.alerts?.length
  chosenFreeBusy.value = editing.free_busy_status || null
  const id = editing.calendars?.[0]?.calendar_id
  if (id) calendar.value = `${editing.account}|${id}`
}
const copyMeetLink = async () => {
  try {
    await navigator.clipboard.writeText(new URL(meetUrl.value, window.location.origin).href)
  } catch {
    toast.error(__('Could not copy the link'))
    return
  }
  toast.success(__('Link copied'))
}
const joinMeet = () => {
  if (meetUrl.value) window.open(meetUrl.value, '_blank', 'noopener')
}
// An event that already has a call keeps it; editing can only add one.
const keptMeet = !!editing && !!meetUrl.value
const original = editing && formEventFields(editedForm(), { occurrence: editing, scope: 'series' })
const updating =
  editing && original
    ? useEventUpdate({
        edited: editing,
        fields: (scope) => formEventFields(editedForm(), { occurrence: editing, scope }),
        original: () => original,
        extraChange: () => addMeetLink.value,
        prepare: mintMeetLink,
        onSaved: () => emit('saved'),
      })
    : null
const busy = computed(() => updating?.saving.value ?? saving.value)
const unchanged = computed(() => !!updating && !updating.dirty.value && !editing?.isDraft)
const { isMobile } = useScreenSize()

// Closing the form with something written keeps it, as the old dialog did: a new event or a
// draft is saved as a draft, with Discard on the toast, and a saved event asks before its edits
// are lost. Resolves whether the form may close now.
// A form opened from a mail starts with a title and guests; only what is added after counts.
const content = () =>
  JSON.stringify([
    form.title.trim(),
    guests.value.map((guest) => guest.email),
    form.description.trim(),
    locations.value.map((place) => place.trim()).filter(Boolean),
    addMeetLink.value,
  ])
const pristine = content()
const written = computed(() => (updating ? updating.dirty.value : content() !== pristine))
const discardDraft = useMutation(api.calendar.events.delete, { silent: true })
// The list opens with whoever organises it once anyone is invited, and always on someone
// else's event, so it is plain who the invitations come from.
const organizerRow = computed<FormParticipant | null>(() => {
  if (editing) {
    const email = editing.organizer
    if (!email) return null
    const seat = editing.participants?.find((person) => sameEmail(person.email, email))
    return { ...(seat ?? { email }), isOrganizer: true }
  }
  const mine = identity.value
  if (!mine) return null
  const user = store.userResource.data
  return {
    email: mine.email,
    _name: mine._name || user?.full_name,
    user_image: user?.user_image,
    isOrganizer: true,
  }
})
const listed = computed(() => {
  const organizer = organizerRow.value
  const others =
    !!editing?.organizer && !ownAddresses().some((own) => sameEmail(own, editing.organizer))
  return organizer && (guests.value.length || others) ? [organizer, ...guests.value] : undefined
})

async function leave(): Promise<boolean> {
  if (saving.value || updating?.saving.value) return false
  if (!written.value) return true
  const keepable =
    !askBeforeLeaving && !problem.value && (editing ? !!editing.isDraft : !!identity.value)
  if (!keepable)
    return confirm({
      title: __('Discard changes?'),
      message: editing
        ? __('Your unsaved edits to this event will be lost.')
        : __('This event has not been saved and will be lost'),
      confirmLabel: __('Discard'),
      cancelLabel: __('Keep editing'),
      destructive: true,
    })
  await save(true, { discardable: true })
  return false
}
defineExpose({ leave })

const createdId = (result: unknown) =>
  typeof result === 'string'
    ? result
    : result && typeof result === 'object' && 'event_id' in result
      ? String(result.event_id)
      : ''

async function save(asDraft: boolean, { discardable = false } = {}) {
  if (problem.value || saving.value) return
  if (updating) return updating.save(asDraft)
  saving.value = asDraft ? 'draft' : 'send'
  const sending = (async () => {
    await mintMeetLink()
    return create.run({
      account: account.value,
      ...formEventFields(eventForm(), { scope: 'series' }),
      draft: asDraft,
      send_scheduling_messages: !asDraft && guests.value.length > 0,
    })
  })()
  const owner = account.value
  const made = (result: unknown): CreatedEvent => ({
    id: createdId(result),
    account: owner,
    date: range.first,
  })
  const created = asDraft ? __('Draft saved') : __('Event created')
  const discard = (id: string) => ({
    label: __('Discard'),
    onClick: () =>
      discardDraft
        .run({ account: owner, ids: [id], send_scheduling_messages: false })
        .then(() => {
          toast.success(__('Draft discarded'))
          emit('saved')
        })
        .catch(() => toast.error(__('Could not discard the draft. Try again.'))),
  })
  if (discardable)
    sending.then(
      (result) => {
        const id = createdId(result)
        toast.success(__('Draft saved'), id ? { action: discard(id) } : undefined)
      },
      () => toast.error(__('Could not save the draft. Try again.')),
    )
  else
    toast.promise(sending, {
      loading: asDraft ? __('Saving draft…') : __('Creating event…'),
      success:
        !asDraft && createdAction
          ? (result: unknown) => ({ message: created, action: createdAction(made(result)) })
          : created,
      error: (error: unknown) =>
        (error instanceof TransportError && error.type !== 'NetworkError'
          ? __(error.message)
          : null) || __('Could not save the event'),
    })
  const saved = await sending.then(
    (result) => ({ result }),
    () => null,
  )
  saving.value = null
  if (!saved) return
  if (!asDraft) emit('created', made(saved.result))
  emit('saved')
}
</script>
