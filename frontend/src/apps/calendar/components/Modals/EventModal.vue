<script setup lang="ts">
import {
  Button,
  Dialog,
  Dropdown,
  FormControl,
  LoadingIndicator,
  Switch,
  toast,
  Tooltip,
} from 'frappe-ui'
import {
  AlignLeft,
  Bell,
  Briefcase,
  CalendarDays,
  ChevronDown,
  Clock,
  Copy,
  MapPin,
  MoreHorizontal,
  Pencil,
  Users,
  X,
} from 'lucide-vue-next'
import { DialogDescription, DialogTitle } from 'reka-ui'
import { computed, nextTick, reactive, ref, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
import EventAlertList from '@/apps/calendar/components/EventAlertList.vue'
import MeetRoomPicker from '@/apps/calendar/components/MeetRoomPicker.vue'
import MobileEventForm from '@/apps/calendar/components/mobile/MobileEventForm.vue'
import MobileScreenHeader from '@/apps/calendar/components/mobile/MobileScreenHeader.vue'
import EventRepeatSettingsModal from '@/apps/calendar/components/Modals/EventRepeatSettingsModal.vue'
import RecurringScopeModal from '@/apps/calendar/components/Modals/RecurringScopeModal.vue'
import ParticipantSelector from '@/apps/calendar/components/ParticipantSelector.vue'
import { useAvailability } from '@/apps/calendar/composables/useAvailability'
import { useEventDelete } from '@/apps/calendar/composables/useEventDelete'
import { userStore } from '@/apps/calendar/stores/user'
import type { ParticipantIdentity } from '@/apps/calendar/types/doctypes'
import { getMeetUrl, getReorderedParticipants } from '@/apps/calendar/utils'
import { defaultFreeBusy } from '@/apps/calendar/utils/availability'
import { defaultCalendar, destinationOptions } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
import { inUserTimeZone } from '@/apps/calendar/utils/datetime'
import dayjs from '@/apps/calendar/utils/dayjs'
import { serverEventId } from '@/apps/calendar/utils/eventIdentity'
import { VISIBILITY_OPTIONS } from '@/apps/calendar/utils/eventOptions'
import {
  formEventFields,
  formStart,
  occurrenceStart,
  type EventForm,
} from '@/apps/calendar/utils/eventWrite'
import { getRepeatMessage, type EventAlert } from '@/apps/calendar/utils/format'
import {
  draftGuests,
  newEventTimes,
  seatOrganizer,
  withoutReader,
  type CreatedEvent,
  type NewEventDraft,
} from '@/apps/calendar/utils/newEventDraft'
import {
  isFirstOccurrence,
  scopeOptions,
  type RecurringScope,
} from '@/apps/calendar/utils/recurringScope'
import { MeetIcon } from '@/apps/meet'
import { useScreenSize } from '@/composables/useScreenSize'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const show = defineModel<boolean>()
const {
  selectedEvent,
  createdAction,
  askBeforeLeaving,
  loading: loadingContext,
} = defineProps<{
  selectedEvent: any
  createdAction?: (created: CreatedEvent) => { label: string; onClick: () => void }
  askBeforeLeaving?: boolean
  loading?: boolean
}>()
const emit = defineEmits<{
  reloadEvents: []
  created: [event: CreatedEvent]
  afterLeave: []
}>()
const store = userStore()
const user = store.userResource
const { participantIdentities, calendars } = store
const { isMobile } = useScreenSize()
const isNew = computed(() => !selectedEvent?.calendarEvent)
const defaultInvite = useQuery(api.meet.rooms.defaultInvite, () =>
  show.value && isNew.value ? {} : false,
)
const rememberInviteRoom = useMutation(api.meet.rooms.setDefaultInvite)
const loading = computed(
  () =>
    loadingContext || (show.value && isNew.value && !defaultInvite.data && !defaultInvite.error),
)
const isDraft = computed(() => !!selectedEvent?.calendarEvent?.isDraft)
const savingDraft = ref(false)

const titleInput = ref<HTMLInputElement | null>(null)
const isTitleFocused = ref(false)

const getEventData = () => {
  if (isNew.value) return getDefaultEventData()
  const { calendarEvent: ev } = selectedEvent
  const start = occurrenceStart(ev)
  const end = start.add(dayjs.duration(ev.duration))
  const displayEnd = ev.isAllDay ? end.subtract(1, 'day') : end
  return {
    title: ev.title || '',
    organizer: ev.organizer,
    account: ev.account,
    calendar_ids: ev.calendars?.map((c) => c.calendar_id) ?? [],
    isAllDay: ev.isAllDay,
    repeat: !!ev.recurrence_rule?.frequency,
    startDate: start.format('YYYY-MM-DD'),
    startTime: start.format('HH:mm'),
    endDate: displayEnd.format('YYYY-MM-DD'),
    endTime: end.format('HH:mm'),
    free_busy_status: ev.free_busy_status,
    privacy: ev.privacy || 'Public',
    locations: ev.locations.map((l) => l._name),
    links: ev.links ? [...ev.links] : [],
    alerts: ev.alerts?.map(parseAlert) ?? [],
    followsDefaults: !!ev.use_default_alerts && !ev.alerts?.length,
    description: ev.description || '',
    participants: [...ev.participants],
    recurrence_rule: ev.recurrence_rule,
    addMeetLink: hasMeetLink(ev),
  }
}

const DEFAULT_DURATION_MINUTES = 60

const defaultAlert = (isAllDay: boolean, startDate: string) =>
  isAllDay
    ? {
        type: 'AbsoluteTrigger',
        action: 'Display',
        date: startDate,
        time: '09:00',
      }
    : {
        type: 'OffsetTrigger',
        action: 'Display',
        number: 10,
        unit: 'minutes',
        direction: -1,
        relative_to: 'Start',
      }

const defaultStartTime = (date: string) =>
  dayjs(date).isToday() ? dayjs().add(1, 'hour').startOf('hour').format('HH:mm') : '10:00'

const SLOT_TIME_FORMATS = ['h:mm a', 'h a', 'HH:mm']
const getDefaultEventData = () => {
  const prefill: NewEventDraft | undefined = selectedEvent?.prefill
  const slotDate = dayjs(selectedEvent.date).format('YYYY-MM-DD')
  const { isAllDay, startDate, startTime, endDate, endTime } = newEventTimes(
    prefill,
    {
      date: slotDate,
      time: selectedEvent?.time
        ? dayjs(selectedEvent.time, SLOT_TIME_FORMATS).format('HH:mm')
        : defaultStartTime(selectedEvent.date),
      isAllDay: selectedEvent?.isFullDay === true,
    },
    DEFAULT_DURATION_MINUTES,
  )

  const calendar = defaultCalendar(calendars.data)
  const identity = store.organizerIdentity
  const guests = withoutReader(draftGuests(prefill), ownAddresses())
  return {
    title: prefill?.title ?? '',
    organizer: identity?.email,
    account: store.accountId,
    calendar_ids: [calendar?.id].filter(Boolean),
    isAllDay,
    repeat: false,
    startDate,
    startTime,
    endDate,
    endTime,
    locations: [],
    links: defaultInvite.data?.meeting_url
      ? [{ href: defaultInvite.data.meeting_url, content_type: 'text/html' }]
      : [],
    alerts: [defaultAlert(isAllDay, startDate)],
    followsDefaults: false,
    description: '',
    free_busy_status: defaultFreeBusy(isAllDay),
    privacy: 'Public',
    participants: identity ? seatOrganizer(guests, organizerParticipant(identity)) : guests,
    recurrence_rule: {},
    addMeetLink: false,
  }
}

const ownAddresses = () =>
  [...(store.identities.data ?? []), ...(store.participantIdentities.data ?? [])].map(
    (identity) => identity.email,
  )

const organizerParticipant = (identity: ParticipantIdentity) => ({
  email: identity.email,
  user_image: user.data.user_image,
  _name: identity._name || user.data.full_name,
  participation_status: 'ACCEPTED',
})
const event = reactive<EventForm & { account?: string; repeat?: boolean; addMeetLink?: boolean }>(
  {},
)
let originalParams: Record<string, unknown> = {}

const missingOrganizer = computed(() => isNew.value && !event.organizer)

const startsAt = computed(() => formStart(event))
const endsAt = computed(() => dayjs(`${event.endDate}T${event.isAllDay ? '00:00' : event.endTime}`))
const isDateTimeValid = computed(() => {
  if (!event.startDate || !event.endDate) return false
  if (!event.isAllDay && (!event.startTime || !event.endTime)) return false
  if (!startsAt.value.isValid() || !endsAt.value.isValid()) return false
  if (event.isAllDay) return !endsAt.value.isBefore(startsAt.value, 'day')
  return endsAt.value.isAfter(startsAt.value)
})
const { conflicts } = useAvailability({
  form: () => event,
  account: () => event.account,
  uid: () => selectedEvent?.calendarEvent?.uid,
  calendars: () => calendars.data,
  ownEmails: ownAddresses,
})
const participants = computed(() =>
  getReorderedParticipants(
    event.participants,
    event.organizer,
    selectedEvent?.calendarEvent?.participants,
  ),
)
const eventParams = computed(() =>
  formEventFields(event, { occurrence: selectedEvent?.calendarEvent, scope: editScope.value }),
)
const patch = computed(() => {
  const current: Record<string, unknown> = eventParams.value
  const changed = Object.fromEntries(
    [...new Set([...Object.keys(current), ...Object.keys(originalParams)])].flatMap((k) =>
      JSON.stringify(current[k]) !== JSON.stringify(originalParams[k]) ? [[k, current[k]]] : [],
    ),
  )
  if ('start' in changed && !('time_zone' in changed))
    changed.time_zone = eventParams.value.time_zone
  if ('alerts' in changed) changed.use_default_alerts = false
  return changed
})

const parseAlert = (a: any) => {
  if (a.type === 'AbsoluteTrigger')
    return {
      type: a.type,
      action: a.action,
      date: inUserTimeZone(a.when).format('YYYY-MM-DD'),
      time: inUserTimeZone(a.when).format('HH:mm'),
    }
  const d = dayjs.duration(a.offset).$d
  const units = ['weeks', 'days', 'hours', 'minutes']
  const unit = units.find((u) => d[u]) ?? 'minutes'
  const number = d[unit]
  return {
    type: a.type,
    action: a.action,
    number: Math.abs(number),
    unit,
    direction: a.offset.startsWith('-') ? -1 : 1,
    relative_to: a.relative_to,
  }
}
const hasParticipantsOtherThanUser = (participants: any[]) =>
  participants?.some((p) => participantIdentities.data.every((i) => i.email !== p.email)) ?? false
const hasMeetLink = (ev: any) =>
  (ev?.links || []).some((link: any) => link?.href?.includes('/meet/')) ||
  !!ev?.description?.includes('/meet/')

const meetUrl = computed(() => {
  const href =
    event.links?.find((item: any) => item?.href?.includes('/meet/'))?.href ||
    event.description?.match(/https?:\/\/\S+\/meet\/[a-zA-Z0-9-]+|\/meet\/[a-zA-Z0-9-]+/)?.[0]
  if (!href) return ''
  return getMeetUrl(href) || href.replace(/\W+$/, '')
})
const removeMeetLink = () => {
  event.links = event.links?.filter(
    (link) => typeof link.href !== 'string' || !link.href.includes('/meet/'),
  )
}
const inviteRooms = computed<NonNullable<typeof defaultInvite.data>['rooms']>((previous) =>
  show.value ? (isNew.value ? (defaultInvite.data?.rooms ?? []) : []) : (previous ?? []),
)
const meetAddress = (url: string) => url.match(/\/meet\/[^/?#]+/)?.[0].slice(1)
const useRoom = (url: string) => {
  removeMeetLink()
  event.addMeetLink = false
  event.links = [...(event.links || []), { href: url, content_type: 'text/html' }]
}
const useNewRoom = () => {
  removeMeetLink()
  event.addMeetLink = true
}
const setMeet = (on: boolean) => {
  if (!on) {
    if (isNew.value) removeMeetLink()
    event.addMeetLink = false
    return
  }
  const url = defaultInvite.data?.meeting_url
  if (isNew.value && url) useRoom(url)
  else event.addMeetLink = true
}
const pickInviteRoom = (url: string | null) => {
  if (url === null) {
    useNewRoom()
    void rememberInviteRoom.run({ room: null }).catch(() => {})
    return
  }
  const room = inviteRooms.value.find((option) => option.meeting_url === url)
  if (!room) return
  useRoom(url)
  void rememberInviteRoom.run({ room: room.room }).catch(() => {})
}
const roomChoiceLabel = computed(() => meetAddress(meetUrl.value) || __('New link'))
const joinMeet = () => {
  if (meetUrl.value) window.open(meetUrl.value, '_blank', 'noopener')
}

const pendingMeetAttach = computed(
  () => !isNew.value && event.addMeetLink && !hasMeetLink(selectedEvent?.calendarEvent),
)
const copyMeetLink = async () => {
  await navigator.clipboard.writeText(new URL(meetUrl.value, window.location.origin).href)
  toast.success(__('Frappe Meet link copied'))
}
const meetLinkDisplay = computed(() =>
  meetUrl.value
    ? new URL(meetUrl.value, window.location.origin).href.replace(/^https?:\/\//, '')
    : '',
)

let previousStart: { date?: string; time?: string } | null = null
const formOpen = computed(() => !!show.value && !loading.value)
watch(
  formOpen,
  (val) => {
    if (!val) return
    Object.assign(event, getEventData())
    previousStart = {
      date: event.startDate,
      time: event.startTime,
    }
    originalParams = JSON.parse(JSON.stringify(eventParams.value))
  },
  { immediate: true },
)
watch(loading, (now, before) => {
  if (before && !now && show.value && isNew.value && !isMobile.value)
    void nextTick(() => {
      titleInput.value?.focus()
      titleInput.value?.select()
    })
})
watch(show, (val) => {
  if (!val && isMobile.value) void nextTick(() => emit('afterLeave'))
})

watch(
  () => store.organizerIdentity,
  (identity) => {
    if (!show.value || !identity || !isNew.value || event.organizer) return
    event.organizer = identity.email
    event.participants = seatOrganizer(event.participants ?? [], organizerParticipant(identity))
  },
)
watch(
  () => ownAddresses().join(),
  () => {
    if (!show.value || !isNew.value) return
    event.participants = withoutReader(event.participants ?? [], ownAddresses(), event.organizer)
  },
)
watch(
  () => [event.startDate, event.startTime],
  ([startDate, startTime]) => {
    const previous = previousStart
    previousStart = {
      date: startDate,
      time: startTime,
    }
    if (!previous?.date || !startDate) return
    if (previous.date === startDate && previous.time === startTime) return

    if (
      event.isAllDay &&
      event.alerts?.length === 1 &&
      JSON.stringify(event.alerts[0]) === JSON.stringify(defaultAlert(true, previous.date))
    )
      event.alerts = [defaultAlert(true, startDate)]
    if (event.isAllDay) {
      const days = dayjs(event.endDate).diff(dayjs(previous.date), 'day')
      event.endDate = dayjs(startDate).add(Math.max(days, 0), 'day').format('YYYY-MM-DD')
      return
    }
    const start = dayjs(`${startDate}T${startTime}`)
    if (!start.isValid()) return
    const gap = dayjs(`${event.endDate}T${event.endTime}`).diff(
      dayjs(`${previous.date}T${previous.time}`),
      'minute',
    )
    const end = start.add(gap > 0 ? gap : DEFAULT_DURATION_MINUTES, 'minute')
    event.endDate = end.format('YYYY-MM-DD')
    event.endTime = end.format('HH:mm')
  },
)
watch(
  () => [event.endDate, event.endTime],
  ([endDate, endTime]) => {
    if (event.isAllDay || !endDate || !endTime) return
    const end = dayjs(`${endDate}T${endTime}`)
    if (!end.isValid() || end.isAfter(startsAt.value)) return
    const start = end.subtract(DEFAULT_DURATION_MINUTES, 'minute')
    event.startDate = start.format('YYYY-MM-DD')
    event.startTime = start.format('HH:mm')
  },
)
const showRepeatSettings = ref(false)
watch(showRepeatSettings, (val) => {
  if (!val && !event.recurrence_rule?.frequency) event.repeat = false
})
const locationsEl = ref<HTMLElement | null>(null)
const addLocation = async () => {
  event.locations.push('')
  await nextTick()
  const inputs = locationsEl.value?.querySelectorAll('input')
  inputs?.[inputs.length - 1]?.focus()
}

const toggleRepeat = () => {
  if (event.recurrence_rule?.frequency) {
    showRepeatSettings.value = true
    return
  }
  event.repeat = !event.repeat
  if (event.repeat) showRepeatSettings.value = true
  else event.recurrence_rule = {}
}

const FIELD_ICON_SIZE = 16

const eventCalendar = computed({
  get: () => event.calendar_ids?.[0] && `${event.account}|${event.calendar_ids[0]}`,
  set: (name: string) => (event.calendar_ids = [name.split('|')[1]]),
})

const eventCalendarOptions = computed(() =>
  destinationOptions(store.calendarOptions, eventCalendar.value).filter(
    (option) => option.account === event.account,
  ),
)
const repeatLabel = computed(() => {
  if (!event.recurrence_rule?.frequency) return __('Repeat')
  const message = getRepeatMessage(event.recurrence_rule)
  return __('Repeats {0}', [message.charAt(0).toLowerCase() + message.slice(1)])
})

const announceCreated = (result: unknown) => {
  if (savingDraft.value) return
  emit('created', createdEvent(result))
}
const createdEvent = (result: unknown): CreatedEvent => ({
  id: createdId(result),
  account: event.account ?? '',
  date: event.startDate ?? '',
})
const handleSuccess = () => {
  show.value = false
  emit('reloadEvents')
}
const createEvent = useMutation(api.calendar.events.create, {
  silent: true,
})
const createEventInput = ({ sendEmail }: { sendEmail: boolean }) => ({
  account: event.account,
  ...eventParams.value,
  draft: savingDraft.value,
  send_scheduling_messages: sendEmail,
})
async function createEventSubmit({ sendEmail }: { sendEmail: boolean }) {
  const result = await createEvent.run(
    createEventInput({
      sendEmail,
    }),
  )
  announceCreated(result)
  handleSuccess()
  return result
}
const createMeetEvent = useMutation(api.meet.meetings.createCalendar, {
  silent: true,
})
async function createMeetEventSubmit({ sendEmail }: { sendEmail: boolean }) {
  const result = await createMeetEvent.run({
    account: event.account,
    ...eventParams.value,
    send_scheduling_messages: sendEmail,
  })
  announceCreated(result)
  handleSuccess()
  return result
}

const instancePatch = computed(() => {
  const { time_zone: zone, calendar_ids: _, ...rest } = patch.value
  const eventZone = selectedEvent.calendarEvent?.time_zone
  if (!('start' in rest) || !eventZone || !dayjs?.tz || event.isAllDay) return rest
  return {
    ...rest,
    start: dayjs
      .tz(rest.start, zone || userTimeZone())
      .tz(eventZone)
      .format('YYYY-MM-DD[T]HH:mm:ss'),
  }
})
const editEventInstance = useMutation(api.calendar.events.updateInstance, {
  silent: true,
})
const editEventInstanceInput = ({ sendEmail }: { sendEmail: boolean }) => ({
  account: event.account,
  master_id: selectedEvent.calendarEvent.master_id,
  recurrence_id: selectedEvent.calendarEvent.recurrence_id,
  patch: instancePatch.value,
  send_scheduling_messages: sendEmail,
})
async function editEventInstanceSubmit({ sendEmail }: { sendEmail: boolean }) {
  const result = await editEventInstance.run(
    editEventInstanceInput({
      sendEmail,
    }),
  )
  handleSuccess()
  return result
}

const splitSeries = useMutation(api.calendar.events.splitSeries, {
  silent: true,
})
const splitSeriesInput = ({ sendEmail }: { sendEmail: boolean }) => ({
  account: event.account,
  master_id: selectedEvent.calendarEvent.master_id,
  recurrence_id: selectedEvent.calendarEvent.recurrence_id,
  ...eventParams.value,
  send_scheduling_messages: sendEmail,
})
async function splitSeriesSubmit({ sendEmail }: { sendEmail: boolean }) {
  const result = await splitSeries.run(
    splitSeriesInput({
      sendEmail,
    }),
  )
  handleSuccess()
  return result
}
const editEvent = useMutation(api.calendar.events.update, {
  silent: true,
})
const editEventInput = ({ sendEmail }: { sendEmail: boolean }) => ({
  account: event.account,
  id: serverEventId(selectedEvent.calendarEvent),
  uid: selectedEvent.calendarEvent.uid,
  ...eventParams.value,
  draft: savingDraft.value,
  send_scheduling_messages: sendEmail,
})
async function editEventSubmit({ sendEmail }: { sendEmail: boolean }) {
  const result = await editEvent.run(
    editEventInput({
      sendEmail,
    }),
  )
  handleSuccess()
  return result
}
const createMeetLink = useMutation(api.meet.rooms.createLink, {
  silent: true,
})

const editScope = ref<RecurringScope>('series')
const submitEvent = (sendEmail: boolean) => {
  const recurring = !!selectedEvent.calendarEvent?.recurrence_id
  const sendEvent = isNew.value
    ? event.addMeetLink
      ? createMeetEventSubmit
      : createEventSubmit
    : recurring && editScope.value === 'instance'
      ? editEventInstanceSubmit
      : recurring && editScope.value === 'following'
        ? splitSeriesSubmit
        : editEventSubmit
  const messages = isDraft.value
    ? {
        loading: __('Sending event…'),
        success: __('Event sent'),
      }
    : isNew.value
      ? {
          loading: __('Creating event…'),
          success: __('Event created'),
        }
      : {
          loading: __('Updating event…'),
          success: __('Event updated'),
        }

  const attachMeetLink = pendingMeetAttach.value
  const submit = async () => {
    const alreadyMinted = (event.links || []).some((l: any) => l?.href?.includes('/meet/'))
    if (attachMeetLink && !alreadyMinted) {
      const { meeting_url } = await createMeetLink.run({
        account: event.account,
        title: event.title,
      })
      event.links = [
        ...(event.links || []),
        {
          href: meeting_url,
          content_type: 'text/html',
        },
      ]
    }
    return sendEvent({
      sendEmail,
    })
  }
  const offer = isNew.value && createdAction
  const account = event.account ?? ''
  const date = event.startDate ?? ''
  toast.promise(submit(), {
    ...messages,
    ...(offer && {
      success: (result: unknown) => ({
        message: messages.success,
        action: offer({ account, date, id: createdId(result) }),
      }),
    }),
    error: (error: unknown) =>
      (error instanceof TransportError && error.type !== 'NetworkError'
        ? __(error.message)
        : null) || __('Could not save the event'),
  })
  showNotifyParticipantsModal.value = false
}

const createdId = (result: unknown) =>
  typeof result === 'string'
    ? result
    : result && typeof result === 'object' && 'event_id' in result
      ? String(result.event_id)
      : ''

const isDirty = computed(() => Object.keys(patch.value).length > 0 || pendingMeetAttach.value)
const showDiscardModal = ref(false)
const cancel = () => {
  if (!loading.value && isDirty.value) showDiscardModal.value = true
  else show.value = false
}

const canKeepAsDraft = computed(() => canSaveDraft.value && !missingOrganizer.value)
const saveDraftFromDiscard = () => {
  showDiscardModal.value = false
  saveDraftAndLeave()
}
const discardChanges = () => {
  showDiscardModal.value = false
  show.value = false
}
const leave = () => {
  if (loading.value || !isDirty.value) {
    show.value = false
    return
  }
  if (canKeepAsDraft.value && !askBeforeLeaving) saveDraftAndLeave()
  else showDiscardModal.value = true
}
const discardDraft = useMutation(api.calendar.events.delete, {
  silent: true,
})
const discardDraftInput = ({ id, account }: { id: string; account: string }) => ({
  account,
  ids: [id],
  send_scheduling_messages: false,
})
async function discardDraftSubmit(input: { id: string; account: string }) {
  const result = await discardDraft.run(discardDraftInput(input))
  toast.success(__('Draft discarded'))
  emit('reloadEvents')
  return result
}
const saveDraftAndLeave = async () => {
  if (!isDateTimeValid.value) {
    showDiscardModal.value = true
    return
  }
  savingDraft.value = true
  const account = event.account
  try {
    const result = await (isNew.value ? createEventSubmit : editEventSubmit)({
      sendEmail: false,
    })
    const id = isNew.value ? result : serverEventId(selectedEvent.calendarEvent)
    toast.success(__('Draft saved'), {
      action: {
        label: __('Discard'),
        onClick: () =>
          discardDraftSubmit({
            id,
            account,
          }).catch(() => toast.error(__('Could not discard the draft. Try again.'))),
      },
    })
  } catch {
    toast.error(__('Could not save the draft. Try again.'))
  } finally {
    savingDraft.value = false
  }
}
const showNotifyParticipantsModal = ref(false)
const showRecurringEventModal = ref(false)
const handleSave = () => {
  if (!isDateTimeValid.value) {
    toast.error(__('Enter a valid date and an end time after the start time.'))
    return
  }
  const needsEmail =
    hasParticipantsOtherThanUser(selectedEvent?.calendarEvent?.participants) ||
    hasParticipantsOtherThanUser(event.participants)
  if (needsEmail) showNotifyParticipantsModal.value = true
  else submitEvent(false)
}
const handleSaveRecurringEvent = (scope: RecurringScope) => {
  editScope.value = scope
  showRecurringEventModal.value = false
  handleSave()
}
const shouldShowRecurringEventModal = computed(
  () =>
    selectedEvent?.calendarEvent?.recurrence_id &&
    !Object.keys(patch.value).includes('recurrence_rule'),
)

const addAlert = (alert: EventAlert) => {
  event.followsDefaults = false
  event.alerts.push(alert)
}

const setAlerts = (alerts: EventAlert[]) => {
  event.followsDefaults = false
  event.alerts = alerts
}
const addAlertOptions = computed(() => [
  {
    label: __('Relative to Event'),
    onClick: () =>
      addAlert({
        type: 'OffsetTrigger',
        action: 'Display',
        number: 10,
        unit: 'minutes',
        direction: -1,
        relative_to: 'Start',
      }),
  },
  {
    label: __('On Specific Date'),
    onClick: () =>
      addAlert({
        type: 'AbsoluteTrigger',
        action: 'Display',
        date: dayjs(event.startDate).subtract(1, 'day').format('YYYY-MM-DD'),
        time: '09:00',
      }),
  },
])

const setAllDay = (isAllDay: boolean) => {
  const untouched =
    event.alerts?.length === 1 &&
    JSON.stringify(event.alerts[0]) ===
      JSON.stringify(defaultAlert(event.isAllDay, event.startDate))
  if (isNew.value && event.free_busy_status === defaultFreeBusy(event.isAllDay))
    event.free_busy_status = defaultFreeBusy(isAllDay)
  event.isAllDay = isAllDay
  if (untouched) event.alerts = [defaultAlert(isAllDay, event.startDate)]

  if (!isAllDay && !endsAt.value.isAfter(startsAt.value))
    event.startTime = defaultStartTime(event.startDate)
}

const {
  deleteOption,
  isDeleting,
  showScopeModal: showDeleteScopeModal,
  deleteScopeModalProps,
  deleteScope,
  showNotifyModal: showNotifyDeleteModal,
  pendingDelete,
  NOTIFY_DELETE_OPTIONS,
} = useEventDelete(
  () => selectedEvent?.calendarEvent,
  () => {
    show.value = false
    emit('reloadEvents')
  },
)
const eventOptions = computed(() => [deleteOption.value])

const isSaving = computed(
  () =>
    createEvent.isPending ||
    editEvent.isPending ||
    editEventInstance.isPending ||
    splitSeries.isPending ||
    createMeetEvent.isPending,
)
const disableSave = computed(() => {
  if (isSaving.value || missingOrganizer.value) return true
  if (!isDateTimeValid.value) return true
  if (isDraft.value) return false
  if (!isNew.value && !Object.keys(patch.value).length && !pendingMeetAttach.value) return true
  return false
})

const canSaveDraft = computed(() => isNew.value || isDraft.value)
const draftOptions = computed(() => [
  {
    label: __('Save as draft'),
    icon: 'lucide-file-pen-line',
    onClick: saveDraftAndLeave,
  },
])
const handleSaveClick = () => {
  if (shouldShowRecurringEventModal.value) return (showRecurringEventModal.value = true)
  editScope.value = 'series'
  handleSave()
}
const dialogTitle = computed(() =>
  isNew.value ? __('New Event') : isDraft.value ? __('Edit Draft') : __('Edit Event'),
)
const AVAILABILITY_OPTIONS = [
  {
    label: __('Free'),
    value: 'Free',
  },
  {
    label: __('Busy'),
    value: 'Busy',
  },
]
const showNotifyParticipantsOptions = computed(() => ({
  title: __('Notify Participants'),
  icon: 'lucide-bell',
  message:
    isNew.value || isDraft.value
      ? __("Send an email to let attendees know they've been invited?")
      : __('Send an email to let attendees know this event has been updated?'),
}))
const DISCARD_MODAL_OPTIONS = computed(() => ({
  title: __('Discard changes?'),
  icon: 'lucide-trash-2',
  message: isNew.value
    ? __('This event has not been saved and will be lost')
    : __('Your unsaved edits to this event will be lost.'),
}))
const recurringScopeModalProps = computed(() => ({
  title: __('Update repeating event'),
  options: scopeOptions({
    isFirst: isFirstOccurrence(selectedEvent?.calendarEvent),
    unavailable: 'calendar_ids' in patch.value ? ['instance'] : [],
  }),
  confirmLabel: __('Update'),
  loading: isSaving.value,
}))
</script>

<template>
  <Dialog
    v-if="!isMobile"
    :open="show"
    size="4xl"
    bare
    @update:open="(open) => (open ? (show = true) : leave())"
    @after-leave="emit('afterLeave')"
  >
    <template #default>
      <DialogDescription class="sr-only">
        {{ isNew ? __('Create a calendar event.') : __('Edit this calendar event.') }}
      </DialogDescription>
      <div v-if="loading" class="flex h-96 flex-col text-ink-gray-8">
        <div class="flex items-center border-b px-6 py-4">
          <DialogTitle class="text-md font-semibold">{{ dialogTitle }}</DialogTitle>
          <Button variant="ghost" class="ml-auto" :aria-label="__('Close')" @click="leave">
            <template #icon><X :size="18" class="icon text-ink-gray-5" /></template>
          </Button>
        </div>
        <div
          class="flex flex-1 items-center justify-center"
          role="status"
          :aria-label="__('Loading')"
        >
          <LoadingIndicator class="size-5 text-ink-gray-5" />
        </div>
      </div>
      <div v-else class="flex max-h-[85vh] flex-col text-ink-gray-8 max-sm:h-dvh max-sm:max-h-none">
        <div class="flex items-center border-b px-6 py-4">
          <DialogTitle class="text-md font-semibold">{{ dialogTitle }}</DialogTitle>
          <div class="ml-auto flex items-center gap-1">
            <Dropdown v-if="!isNew" :options="eventOptions">
              <Button variant="ghost" :disabled="isDeleting" :aria-label="__('Event options')">
                <template #icon>
                  <MoreHorizontal :size="18" class="icon text-ink-gray-5" />
                </template>
              </Button>
            </Dropdown>
            <Button variant="ghost" @click="leave">
              <template #icon><X :size="18" class="icon text-ink-gray-5" /></template>
            </Button>
          </div>
        </div>

        <div class="flex min-h-0 flex-1 max-sm:flex-col max-sm:overflow-y-auto">
          <div class="min-w-0 flex-1 overflow-y-auto px-6 py-5">
            <div class="pb-4">
              <div
                class="group flex w-full items-center gap-2"
                :class="{ 'cursor-pointer': !isTitleFocused }"
                @click="titleInput?.focus()"
              >
                <div class="grid min-w-0 max-w-full">
                  <span
                    aria-hidden="true"
                    class="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre text-xl font-semibold tracking-tight"
                    >{{ event.title || __('Add title') }}</span
                  >
                  <input
                    ref="titleInput"
                    v-model="event.title"
                    size="1"
                    :autofocus="isNew"
                    :placeholder="__('Add title')"
                    class="col-start-1 row-start-1 w-full border-none bg-transparent p-0 text-xl font-semibold tracking-tight text-ink-gray-8 decoration-[--ink-gray-4] decoration-dotted underline-offset-4 outline-none placeholder:text-ink-gray-4 focus:ring-0"
                    :class="{ 'cursor-pointer group-hover:underline': !isTitleFocused }"
                    @focus="isTitleFocused = true"
                    @blur="isTitleFocused = false"
                  />
                </div>
                <button
                  v-if="event.title && !isTitleFocused"
                  class="shrink-0 cursor-pointer text-ink-gray-4"
                  :title="__('Edit title')"
                >
                  <Pencil class="icon size-4" />
                </button>
              </div>
            </div>

            <div class="rounded-7 border border-outline-gray-2">
              <div class="flex items-center gap-3 border-b px-3.5 py-3">
                <Clock :size="FIELD_ICON_SIZE" class="icon shrink-0 text-ink-gray-5" />
                <span class="flex-1 text-base font-medium">
                  {{ __('Date & Time') }}
                </span>
                <FormControl
                  :model-value="event.isAllDay"
                  :label="__('All Day')"
                  type="checkbox"
                  class="dark:[&_input:not(:checked)]:bg-surface-gray-2"
                  @update:model-value="setAllDay"
                />
              </div>
              <div class="flex gap-3 p-3.5">
                <div class="min-w-0 flex-1 space-y-1.5">
                  <label class="block text-xs text-ink-gray-5">
                    {{ __('Starts') }}
                  </label>
                  <div class="flex gap-2">
                    <FormControl
                      v-model="event.startDate"
                      type="date"
                      format="MMM D, YYYY"
                      :placeholder="__('Select date')"
                      class="min-w-0 flex-[7]"
                    />
                    <FormControl
                      v-if="!event.isAllDay"
                      v-model="event.startTime"
                      type="time"
                      :interval="15"
                      format="h:mm A"
                      :placeholder="__('Select time')"
                      class="min-w-0 flex-[6]"
                    />
                  </div>
                </div>
                <div class="min-w-0 flex-1 space-y-1.5">
                  <label class="block text-xs text-ink-gray-5">
                    {{ __('Ends') }}
                  </label>
                  <div class="flex gap-2">
                    <FormControl
                      v-model="event.endDate"
                      type="date"
                      format="MMM D, YYYY"
                      :placeholder="__('Select date')"
                      class="min-w-0 flex-[7]"
                    />
                    <FormControl
                      v-if="!event.isAllDay"
                      v-model="event.endTime"
                      type="time"
                      :interval="15"
                      format="h:mm A"
                      :placeholder="__('Select time')"
                      class="min-w-0 flex-[6]"
                    />
                  </div>
                </div>
              </div>
              <ConflictNote v-if="conflicts.length" :conflicts="conflicts" class="px-3.5 pb-2" />
              <div class="px-3.5 pb-3.5">
                <div
                  class="group -mx-1.5 flex cursor-pointer items-center gap-2 rounded-6 px-1.5 py-1.5 hover:bg-surface-gray-2"
                  @click="toggleRepeat"
                >
                  <FormControl
                    v-model="event.repeat"
                    type="checkbox"
                    class="pointer-events-none dark:[&_input:not(:checked)]:bg-surface-gray-2"
                  />
                  <span class="min-w-0 flex-1 truncate text-base text-ink-gray-8">
                    {{ repeatLabel }}
                  </span>
                </div>
              </div>
            </div>

            <div
              class="mt-4 flex items-center gap-3 rounded-6 border border-outline-gray-2 px-3.5 py-3"
            >
              <template v-if="isNew && inviteRooms.length && (meetUrl || event.addMeetLink)">
                <MeetIcon class="size-6 shrink-0 text-[#E54E17]" />
                <div class="flex min-w-0 flex-1 items-center gap-1">
                  <span class="sr-only">{{ __('Frappe Meet') }}</span>
                  <div class="-ms-2 min-w-0">
                    <MeetRoomPicker
                      :label="roomChoiceLabel"
                      :url="meetUrl"
                      :rooms="inviteRooms"
                      @pick="pickInviteRoom"
                    />
                  </div>
                  <Button
                    v-if="meetUrl"
                    variant="ghost"
                    class="shrink-0"
                    :tooltip="__('Copy Frappe Meet link')"
                    @click="copyMeetLink"
                  >
                    <template #icon><Copy :size="14" class="icon text-ink-gray-5" /></template>
                  </Button>
                </div>
                <Switch
                  :model-value="true"
                  :aria-label="__('Frappe Meet video call')"
                  @update:model-value="setMeet"
                />
              </template>
              <template v-else-if="meetUrl">
                <MeetIcon class="size-6 shrink-0 text-[#E54E17]" />
                <div class="min-w-0 flex-1">
                  <div class="text-sm font-medium text-ink-gray-8 mb-0.5">
                    {{ __('Frappe Meet') }}
                  </div>
                  <div class="truncate text-xs text-ink-gray-5">{{ meetLinkDisplay }}</div>
                </div>
                <Button
                  variant="ghost"
                  :tooltip="__('Copy Frappe Meet link')"
                  @click="copyMeetLink"
                >
                  <template #icon><Copy :size="14" class="icon text-ink-gray-5" /></template>
                </Button>
                <Button :label="__('Join')" @click="joinMeet" />
                <Switch
                  v-if="isNew"
                  :model-value="true"
                  :aria-label="__('Frappe Meet video call')"
                  @update:model-value="setMeet"
                />
              </template>
              <template v-else>
                <MeetIcon class="size-6 shrink-0 text-[#E54E17]" />
                <span class="flex-1 text-base leading-7">{{
                  __('Add Frappe Meet video call')
                }}</span>
                <Switch
                  :model-value="event.addMeetLink"
                  :aria-label="__('Frappe Meet video call')"
                  @update:model-value="setMeet"
                />
              </template>
            </div>

            <div class="mt-4 flex flex-col gap-4">
              <div class="flex gap-3">
                <MapPin
                  :size="FIELD_ICON_SIZE"
                  class="icon shrink-0 text-ink-gray-5"
                  :class="event.locations?.length ? 'mt-7' : 'mt-2'"
                />
                <div ref="locationsEl" class="min-w-0 flex-1 space-y-2">
                  <div v-for="(_, i) in event.locations" :key="i" class="flex gap-2">
                    <FormControl
                      v-model="event.locations[i]"
                      :label="
                        i === 0
                          ? event.locations?.length > 1
                            ? __('Locations')
                            : __('Location')
                          : ''
                      "
                      :placeholder="__('Meeting location {0}', [i + 1])"
                      class="w-full"
                    />
                    <Button icon="lucide-x" class="mt-auto" @click="event.locations.splice(i, 1)" />
                  </div>
                  <Button
                    v-if="(event.locations?.length ?? 0) < 3"
                    :label="__('Add Location')"
                    @click="addLocation"
                  />
                </div>
              </div>

              <div class="flex gap-3">
                <Bell
                  :size="FIELD_ICON_SIZE"
                  class="icon shrink-0 text-ink-gray-5"
                  :class="event.alerts?.length ? 'mt-7' : 'mt-2'"
                />
                <div class="min-w-0 flex-1 space-y-2">
                  <EventAlertList v-model:alerts="event.alerts" />
                  <Dropdown
                    v-if="event.alerts?.length < 3"
                    :button="{ label: __('Add Alert') }"
                    :options="addAlertOptions"
                  />
                </div>
              </div>

              <div v-if="eventCalendarOptions.length > 1" class="flex gap-3">
                <CalendarDays :size="FIELD_ICON_SIZE" class="icon mt-7 shrink-0 text-ink-gray-5" />
                <FormControl
                  v-model="eventCalendar"
                  type="select"
                  :label="__('Calendar')"
                  :options="eventCalendarOptions"
                  class="min-w-0 flex-1"
                >
                  <template #item-prefix="{ item }">
                    <span
                      class="size-2.5 shrink-0 rounded-full"
                      :style="{ background: eventColor(item.color) }"
                    />
                  </template>
                </FormControl>
              </div>

              <div class="flex gap-3">
                <Briefcase :size="FIELD_ICON_SIZE" class="icon mt-7 shrink-0 text-ink-gray-5" />
                <div class="flex min-w-0 flex-1 gap-3">
                  <FormControl
                    v-model="event.free_busy_status"
                    type="select"
                    :label="__('Availability')"
                    :options="AVAILABILITY_OPTIONS"
                    class="w-full"
                  />
                  <FormControl
                    v-model="event.privacy"
                    type="select"
                    :label="__('Visibility')"
                    :options="VISIBILITY_OPTIONS"
                    class="w-full"
                  />
                </div>
              </div>

              <div class="flex gap-3">
                <AlignLeft :size="FIELD_ICON_SIZE" class="icon mt-7 shrink-0 text-ink-gray-5" />
                <FormControl
                  v-model="event.description"
                  :label="__('Description')"
                  type="textarea"
                  :placeholder="__('Add description')"
                  class="min-w-0 flex-1"
                />
              </div>
            </div>
          </div>

          <div
            class="w-[300px] shrink-0 overflow-y-auto border-l px-5 py-5 max-sm:w-full max-sm:overflow-visible max-sm:border-l-0 max-sm:border-t"
          >
            <div class="mb-3 flex items-baseline gap-2">
              <Users :size="FIELD_ICON_SIZE" class="icon self-center text-ink-gray-5" />
              <span class="text-base font-medium">{{ __('Participants') }}</span>
              <span class="text-sm text-ink-gray-4">{{ participants.length }}</span>
            </div>
            <ParticipantSelector
              v-model="event.participants"
              :account="event.account"
              :display-participants="participants"
              label=""
            />
          </div>
        </div>

        <div class="flex justify-end gap-2 border-t px-6 py-3.5">
          <Button :label="__('Cancel')" variant="outline" @click="cancel" />
          <Tooltip
            :text="
              __(
                'No identity to organize the event. Add a participant identity in Calendar Settings whose email is also one of the account\'s mail identities.',
              )
            "
            :disabled="!missingOrganizer"
          >
            <div class="flex items-center">
              <Button
                :label="__('Save')"
                variant="solid"
                :disabled="disableSave"
                class="min-w-16"
                :class="canSaveDraft && '!rounded-r-none'"
                @click="handleSaveClick"
              />
              <Dropdown v-if="canSaveDraft" :options="draftOptions">
                <Button
                  variant="solid"
                  class="!rounded-l-none border-l border-white/20 dark:border-black/20"
                  :disabled="isSaving || !isDateTimeValid || missingOrganizer"
                  :aria-label="__('More save options')"
                >
                  <template #icon><ChevronDown class="h-4 w-4" /></template>
                </Button>
              </Dropdown>
            </div>
          </Tooltip>
        </div>
      </div>
    </template>
  </Dialog>
  <div v-else-if="show && loading" class="fixed inset-0 z-30 flex flex-col bg-surface-base">
    <MobileScreenHeader :title="dialogTitle" @leave="cancel" />
    <div class="flex flex-1 items-center justify-center" role="status" :aria-label="__('Loading')">
      <LoadingIndicator class="size-5 text-ink-gray-5" />
    </div>
  </div>
  <MobileEventForm
    v-else-if="show"
    v-model:calendar="eventCalendar"
    :event="event"
    :title="dialogTitle"
    :is-new="isNew"
    :disable-save="disableSave"
    :participants="participants"
    :conflicts="conflicts"
    :calendar-choices="eventCalendarOptions"
    :meet-url="meetUrl"
    :meet-link-display="meetLinkDisplay"
    :invite-rooms="inviteRooms"
    :room-choice-label="roomChoiceLabel"
    @pick-invite-room="pickInviteRoom"
    @cancel="cancel"
    @save="handleSaveClick"
    @toggle-repeat="toggleRepeat"
    @set-all-day="setAllDay"
    @set-alerts="setAlerts"
    @join-meet="joinMeet"
    @set-meet="setMeet"
  />
  <EventRepeatSettingsModal
    v-if="event?.startDate"
    v-model="showRepeatSettings"
    :start-date="event.startDate"
    :r-rule="event?.recurrence_rule"
    @update-recurrence-rule="(val) => (event.recurrence_rule = val)"
  />
  <Dialog v-model:open="showDiscardModal" v-bind="DISCARD_MODAL_OPTIONS">
    <template #actions>
      <div class="flex justify-end gap-2 max-sm:flex-col">
        <Button
          v-if="canKeepAsDraft"
          :label="__('Save as draft')"
          variant="solid"
          @click="saveDraftFromDiscard"
        />
        <Button v-else :label="__('Keep editing')" @click="showDiscardModal = false" />
        <Button :label="__('Discard')" variant="subtle" theme="red" @click="discardChanges" />
      </div>
    </template>
  </Dialog>
  <RecurringScopeModal
    v-model="showRecurringEventModal"
    v-bind="recurringScopeModalProps"
    @confirm="handleSaveRecurringEvent"
  />
  <RecurringScopeModal
    v-model="showDeleteScopeModal"
    v-bind="deleteScopeModalProps"
    @confirm="deleteScope"
  />
  <Dialog v-model:open="showNotifyDeleteModal" v-bind="NOTIFY_DELETE_OPTIONS">
    <template #actions>
      <div class="flex justify-end space-x-2">
        <Button variant="outline" @click="pendingDelete?.(false)">
          {{ __('Skip') }}
        </Button>
        <Button variant="solid" @click="pendingDelete?.(true)">
          {{ __('Send Email') }}
        </Button>
      </div>
    </template>
  </Dialog>
  <Dialog v-model:open="showNotifyParticipantsModal" v-bind="showNotifyParticipantsOptions">
    <template #actions>
      <div class="flex justify-end space-x-2">
        <Button variant="outline" @click="submitEvent(false)">
          {{ __('Skip') }}
        </Button>
        <Button variant="solid" @click="submitEvent(true)">
          {{ __('Send Email') }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>
