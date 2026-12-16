<script setup lang="ts">
import DOMPurify from 'dompurify'
import { Avatar, Badge, Button, TabButtons, toast, Tooltip } from 'frappe-ui'
import { computed, inject, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api, useMutation } from '@/api'
import EventBookingLink from '@/apps/calendar/components/BookingPages/EventBookingLink.vue'
import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
import EventParticipantList from '@/apps/calendar/components/EventParticipantList.vue'
import RecurringScopeModal from '@/apps/calendar/components/Modals/RecurringScopeModal.vue'
import { useAvailability } from '@/apps/calendar/composables/useAvailability'
import { useEventDelete } from '@/apps/calendar/composables/useEventDelete'
import { useLeaveActions } from '@/apps/calendar/composables/useLeaveActions'
import { userStore } from '@/apps/calendar/stores/user'
import {
  getMeetUrl,
  getReorderedParticipants,
  locationUrl,
  participationStatusDisplay,
} from '@/apps/calendar/utils'
import { eventSpan } from '@/apps/calendar/utils/availability'
import { canEditEvent, isFromFrappe } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
import { fromEventZone, inUserTimeZone } from '@/apps/calendar/utils/datetime'
import { serverEventId } from '@/apps/calendar/utils/eventIdentity'
import { eventLastDay, isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { getRepeatMessage } from '@/apps/calendar/utils/format'
import { notifyActions } from '@/apps/calendar/utils/notifyActions'
import { scopeOptions, type RecurringScope } from '@/apps/calendar/utils/recurringScope'
import { isTimeOff } from '@/apps/calendar/utils/timeOff'
import type { MailRecipient } from '@/apps/mail'
import { MeetIcon } from '@/apps/meet'
import LinkifiedText from '@/components/LinkifiedText.vue'
import { refusalText } from '@/platform/feedback'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { useScreenSize } from '@/platform/phone-width'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

const { calendarEvent, variant = 'popover' } = defineProps<{
  calendarEvent: any
  variant?: 'popover' | 'sheet'
}>()
const router = useRouter()
const { isMobile } = useScreenSize()

const emit = defineEmits(['close', 'edit', 'reloadEvents', 'emailParticipants'])

const bookedEventId = computed(() => serverEventId(calendarEvent) || '')

const dayjs = inject('$dayjs')

const { participantIdentities, calendars } = userStore()

const userParticipant = computed(() =>
  calendarEvent.participants.find((p) =>
    participantIdentities.data?.some((id) => id.email === p.email),
  ),
)
const answered = ref<string>()
const userResponse = computed(() => answered.value ?? userParticipant.value?.participation_status)
watch(
  () => userParticipant.value?.participation_status,
  () => (answered.value = undefined),
)

const RSVP_OPTIONS = [
  { label: __('Yes'), value: 'ACCEPTED' },
  { label: __('No'), value: 'DECLINED' },
  { label: __('Maybe'), value: 'TENTATIVE' },
]

const rsvpEvent = useMutation(api.calendar.events.respond, { silent: true })
async function respond(response: string, scope: RecurringScope) {
  const id = serverEventId(calendarEvent)
  if (!id || !calendarEvent.account) throw new Error('An RSVP requires an account and event ID')
  await rsvpEvent.run({
    account: calendarEvent.account,
    id,
    response: response.toLowerCase(),
    recurrence_id: scope === 'instance' ? calendarEvent.recurrence_id : null,
  })
  answered.value = response
  emit('reloadEvents')
}

const showRsvpScopeModal = ref(false)
const pendingResponse = ref('')

const submitResponse = (response: string, scope: RecurringScope) => {
  showRsvpScopeModal.value = false
  toast.promise(respond(response, scope), {
    loading: __('Sending response…'),
    success: __('Response sent'),
    error: (error: unknown) => refusalText(error, __('Could not send the response')),
  })
}

const handleSetResponse = (response: string) => {
  if (!response || response === userResponse.value) return
  if (!calendarEvent.recurrence_id) return submitResponse(response, 'series')
  pendingResponse.value = response
  showRsvpScopeModal.value = true
}

const answersOneDate = computed(() => Boolean(calendarEvent.recurrence_rule?.frequency))

const rsvpScopeModalProps = computed(() => ({
  title: __('Respond to repeating event'),
  icon: participationStatusDisplay(pendingResponse.value).name,
  iconTheme: participationStatusDisplay(pendingResponse.value).theme,
  options: scopeOptions({
    unavailable: answersOneDate.value ? [] : ['instance'],
  }).filter((option) => option.value !== 'following'),
  confirmLabel: __('Send response'),
  loading: rsvpEvent.isPending,
}))

const repeatMessage = computed(() =>
  calendarEvent.recurrence_id ? getRepeatMessage(calendarEvent.recurrence_rule) : '',
)

const eventCalendar = computed(
  () => calendarEvent.calendars?.find((c: any) => c.color) ?? calendarEvent.calendars?.[0],
)

const dotColor = computed(() => eventColor(calendarEvent.color || eventCalendar.value?.color))

const timeOff = computed(() => isTimeOff(calendarEvent))

const organizerEmail = computed(() =>
  timeOff.value ? '' : calendarEvent.organizer?.replace('mailto:', ''),
)

const dateLabel = computed(() => {
  const isFullDay = isAllDayEvent(calendarEvent)
  const start = isFullDay
    ? dayjs(calendarEvent.start)
    : fromEventZone(calendarEvent.start, calendarEvent.time_zone)
  const end = start.add(dayjs.duration(calendarEvent.duration))

  const currentYear = dayjs().year()
  const showYear = start.year() !== currentYear || end.year() !== currentYear
  const dateFormat = showYear ? 'ddd, D MMM YYYY' : 'ddd, D MMM'

  if (isFullDay) {
    const lastDay = eventLastDay(start, calendarEvent.duration, true)
    if (!lastDay) return start.format(dateFormat)
    return `${start.format(dateFormat)} - ${lastDay.format(dateFormat)}`
  }

  const isSameDay = start.isSame(end, 'day')
  if (isSameDay)
    return `${start.format('h:mm a')} - ${end.format('h:mm a')} · ${start.format(dateFormat)}`
  return `${start.format(`${dateFormat}, h:mm a`)} - ${end.format(`${dateFormat}, h:mm a`)}`
})

const participantSummary = computed(() => {
  const total = new Set(calendarEvent.participants.map((p) => p.email)).size
  return total === 1 ? __('{0} person', [total]) : __('{0} people', [total])
})

const responseSummary = computed(() => {
  const count = (status: string) =>
    calendarEvent.participants.filter((p) => p.participation_status === status).length

  const parts = [
    count('ACCEPTED') && __('{0} yes', [count('ACCEPTED')]),
    count('DECLINED') && __('{0} no', [count('DECLINED')]),
    count('TENTATIVE') && __('{0} maybe', [count('TENTATIVE')]),
  ].filter(Boolean)

  return parts.join(', ')
})

const orderedParticipants = computed(() => {
  if (timeOff.value) return []
  const ordered = getReorderedParticipants(calendarEvent.participants, calendarEvent.organizer)

  if (!ordered.some((p) => p.isOrganizer) && calendarEvent.organizer)
    return [
      { email: calendarEvent.organizer.replace('mailto:', ''), isOrganizer: true },
      ...ordered,
    ]

  return ordered
})

const VISIBLE_PARTICIPANT_COUNT = 4
const showAllParticipants = ref(false)

const sheetPage = ref<'event' | 'participants'>('event')

const ROW_AVATAR_COUNT = 3
const rowParticipants = computed(() => orderedParticipants.value.slice(0, ROW_AVATAR_COUNT))

const rootRef = ref<HTMLElement | null>(null)
const heldHeight = ref<number | null>(null)

onMounted(() => {
  if (variant === 'popover') rootRef.value?.focus({ preventScroll: true })
})

const pageSlide = ref<'slide-forward' | 'slide-back'>('slide-forward')

const openParticipants = () => {
  heldHeight.value = rootRef.value?.offsetHeight ?? null
  pageSlide.value = 'slide-forward'
  sheetPage.value = 'participants'
}
const backToEvent = () => {
  pageSlide.value = 'slide-back'
  sheetPage.value = 'event'
}
const onPageLeft = () => {
  if (sheetPage.value === 'event') heldHeight.value = null
}

const visibleParticipants = computed(() =>
  showAllParticipants.value
    ? orderedParticipants.value
    : orderedParticipants.value.slice(0, VISIBLE_PARTICIPANT_COUNT),
)

const participantsToEmail = computed<MailRecipient[]>(() =>
  calendarEvent.participants
    .filter((p) => p.email && participantIdentities.data?.every((id) => id.email !== p.email))
    .map((p) => ({ email: p.email, display_name: p._name || undefined })),
)

const formatAlert = (a: any) => {
  if (a.type === 'AbsoluteTrigger') return inUserTimeZone(a.when).format('D MMM, h:mm a')

  const d = dayjs.duration(a.offset).$d
  const units = {
    weeks: [__('week'), __('weeks')],
    days: [__('day'), __('days')],
    hours: [__('hour'), __('hours')],
    minutes: [__('min'), __('min')],
  }
  const unit = Object.keys(units).find((u) => d[u]) ?? 'minutes'
  const number = Math.abs(d[unit])
  const label = units[unit][number === 1 ? 0 : 1]

  if (!number) return __('At time of event')
  return a.offset.startsWith('-')
    ? __('{0} {1} before', [number, label])
    : __('{0} {1} after', [number, label])
}

const ALLOWED_TAGS = [
  'a',
  'p',
  'br',
  'div',
  'span',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'table',
  'caption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
]

const HTML_TAG_RE = new RegExp(`<(${ALLOWED_TAGS.join('|')})\\b[^>]*>`, 'i')

const isHtmlDescription = computed(() => HTML_TAG_RE.test(calendarEvent.description ?? ''))

const sanitizedDescription = computed(() => {
  const clean = DOMPurify.sanitize(calendarEvent.description ?? '', {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'title'],
  })
  const doc = new DOMParser().parseFromString(clean, 'text/html')
  doc.querySelectorAll('a').forEach((anchor) => {
    anchor.setAttribute('target', '_blank')
    anchor.setAttribute('rel', 'noopener noreferrer')
  })
  return doc.body.innerHTML
})

const meetUrl = computed(() => {
  const href = calendarEvent.links?.find((item: any) => item?.href?.includes('/meet/'))?.href
  if (!href) return ''
  return getMeetUrl(href) || href.replace(/\W+$/, '')
})

const meetLinkDisplay = computed(() =>
  meetUrl.value
    ? new URL(meetUrl.value, window.location.origin).href.replace(/^https?:\/\//, '')
    : '',
)

const copyMeetLink = async () => {
  await navigator.clipboard.writeText(new URL(meetUrl.value, window.location.origin).href)
  toast.success(__('Frappe Meet link copied'))
}

const copyInvite = async () => {
  const link = meetUrl.value && new URL(meetUrl.value, window.location.origin).href
  const where = calendarEvent.locations
    ?.map((location) => location._name)
    .filter(Boolean)
    .join(', ')

  const lines = [
    calendarEvent.title || __('Untitled event'),
    dateLabel.value,
    repeatMessage.value,
    where,
    link,
  ]
  await navigator.clipboard.writeText(lines.filter(Boolean).join('\n'))
  toast.success(__('Invite copied'))
}

const joinMeet = () => {
  if (!meetUrl.value) return
  if (meetUrl.value.startsWith('/')) router.push(meetUrl.value)
  else window.open(meetUrl.value, '_blank', 'noopener')
}

const {
  deleteOption,
  isDeleting,
  showScopeModal: showDeleteScopeModal,
  deleteScopeModalProps,
  deleteScope,
  showNotifyModal,
  pendingDelete,
  NOTIFY_DELETE_OPTIONS,
} = useEventDelete(
  () => calendarEvent,
  () => {
    emit('reloadEvents')
    emit('close')
  },
)

const {
  options: leaveOptions,
  mayApprove: mayApproveLeave,
  approve: approveLeave,
  isActing: isActingOnLeave,
  isApproving: isApprovingLeave,
} = useLeaveActions(
  () => calendarEvent,
  () => emit('close'),
)

const canEdit = computed(() => canEditEvent(calendarEvent, calendars.data))
const askedToReply = computed(() => canEdit.value && !!userParticipant.value?.expect_reply)
const { conflicts } = useAvailability({
  span: () => (askedToReply.value ? eventSpan(calendarEvent) : null),
  account: () => calendarEvent.account,
  uid: () => calendarEvent.uid,
})

const dropdownOptions = computed(() => [
  {
    label: __('Edit'),
    icon: 'lucide-square-pen',
    onClick: () => emit('edit'),
    condition: () => canEdit.value,
  },
  {
    label: __('Copy invite'),
    icon: 'lucide-copy',
    onClick: copyInvite,
    condition: () => canEdit.value && participantsToEmail.value.length > 0,
  },
  {
    label: __('View in Desk'),
    icon: 'lucide-external-link',
    onClick: openInDesk,
    condition: () =>
      !!deskName.value && !isFromFrappe(calendarEvent) && session.capabilities.value.systemManager,
  },
  { ...deleteOption.value, condition: () => canEdit.value },
  ...leaveOptions.value,
])

const session = useSession()
const deskName = computed(() => {
  const id = serverEventId(calendarEvent)
  return calendarEvent.account && id ? `${calendarEvent.account}|${id}` : null
})
const openInDesk = () =>
  window.open(`/desk/calendar-event/${encodeURIComponent(deskName.value!)}`, '_blank')?.focus()
</script>

<template>
  <div
    ref="rootRef"
    :tabindex="variant === 'popover' ? -1 : undefined"
    :style="heldHeight ? { height: `${heldHeight}px` } : undefined"
    :class="
      variant === 'sheet'
        ? [
            'relative flex max-h-[90dvh] w-full flex-col overflow-hidden text-left',
            !timeOff && !isFromFrappe(calendarEvent) && 'min-h-[50dvh]',
          ]
        : 'relative flex max-h-[min(var(--reka-popover-content-available-height),40rem)] w-96 flex-col overflow-hidden text-left outline-none'
    "
  >
    <Transition :name="pageSlide" @after-leave="onPageLeft">
      <div
        v-if="sheetPage === 'event'"
        key="event"
        class="flex min-h-0 flex-1 flex-col"
        :class="variant === 'sheet' && 'pb-[calc(env(safe-area-inset-bottom)+0.5rem)]'"
      >
        <div class="flex h-12 shrink-0 items-center gap-3 px-4.5">
          <div class="flex min-w-0 items-center gap-2">
            <Tooltip :text="calendarEvent.title || __('Untitled event')" class="min-w-0">
              <h3 class="text-ink-gray-8 truncate text-md font-semibold leading-tighter">
                {{ calendarEvent.title || __('Untitled event') }}
              </h3>
            </Tooltip>
            <Badge
              v-if="calendarEvent.isDraft && !isFromFrappe(calendarEvent)"
              :label="__('Draft')"
              size="sm"
              class="shrink-0"
            />
            <Badge
              v-if="isFromFrappe(calendarEvent) && calendarEvent.status === 'Tentative'"
              :label="__('Awaiting approval')"
              theme="amber"
              size="sm"
              class="shrink-0"
            />
          </div>
          <div class="ml-auto flex shrink-0 items-center gap-1">
            <AdaptiveDropdown
              v-if="canEdit || leaveOptions.length"
              :options="dropdownOptions"
              :title="calendarEvent.title || __('Untitled event')"
            >
              <Button
                variant="ghost"
                :disabled="isDeleting || isActingOnLeave"
                :aria-label="__('More')"
              >
                <span
                  class="lucide-more-horizontal icon size-3.5 text-ink-gray-7"
                  aria-hidden="true"
                />
              </Button>
            </AdaptiveDropdown>
            <Button
              v-if="variant !== 'sheet'"
              variant="ghost"
              :tooltip="__('Close')"
              @click="emit('close')"
            >
              <span class="lucide-x icon size-3.5 text-ink-gray-7" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div class="-mt-0.5 flex shrink-0 flex-col px-4.5 pb-[15px]">
          <div class="min-w-0 space-y-1.5">
            <div class="flex items-center gap-2 text-sm leading-tighter text-ink-gray-6">
              <span class="break-words">{{ dateLabel }}</span>
            </div>
            <div
              v-if="repeatMessage"
              class="min-w-0 truncate text-sm leading-tighter text-ink-gray-6"
            >
              {{ repeatMessage }}
            </div>
          </div>
        </div>

        <div class="shrink-0 border-t" />

        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div class="flex flex-col" :class="variant === 'sheet' ? 'pt-2' : 'py-2'">
            <template v-if="meetUrl">
              <div class="flex items-center gap-2.5 px-4.5 py-2">
                <MeetIcon class="size-6 shrink-0 text-[#E54E17]" />
                <div class="min-w-0 flex-1">
                  <div class="text-ink-gray-8 text-sm font-medium">
                    {{ __('Frappe Meet') }}
                  </div>
                  <div class="text-ink-gray-5 truncate text-xs">{{ meetLinkDisplay }}</div>
                </div>
                <Button
                  variant="ghost"
                  class="-my-1.5 shrink-0"
                  :tooltip="__('Copy Frappe Meet link')"
                  @click="copyMeetLink"
                >
                  <span class="lucide-copy icon text-ink-gray-5 size-4" aria-hidden="true" />
                </Button>
              </div>
              <div class="px-4.5 py-2">
                <Button
                  variant="subtle"
                  :size="variant === 'sheet' ? 'lg' : 'sm'"
                  class="w-full"
                  :label="__('Join')"
                  @click="joinMeet"
                />
              </div>
            </template>

            <div
              v-for="location in calendarEvent.locations"
              :key="location.uid"
              class="flex items-start gap-2.5 px-4.5 py-2"
            >
              <span
                :class="locationUrl(location._name) ? 'lucide-link' : 'lucide-map-pin'"
                class="icon text-ink-gray-5 mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <a
                v-if="locationUrl(location._name)"
                :href="locationUrl(location._name)!"
                target="_blank"
                rel="noopener noreferrer"
                class="text-ink-blue-6 text-p-sm min-w-0 break-all hover:underline"
              >
                {{ location._name }}
              </a>
              <span v-else class="text-ink-gray-7 text-p-sm min-w-0 break-words">
                {{ location._name }}
              </span>
            </div>

            <div v-if="calendarEvent.alerts?.length" class="flex flex-col gap-1 px-4.5 py-2">
              <div
                v-for="(alert, i) in calendarEvent.alerts"
                :key="i"
                class="flex items-center gap-2.5"
              >
                <span
                  v-if="i === 0"
                  class="lucide-bell icon text-ink-gray-5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span v-else class="size-4 shrink-0" />
                <span class="text-ink-gray-7 min-w-0 break-words text-sm">
                  {{ formatAlert(alert) }}
                </span>
              </div>
            </div>

            <div
              v-if="canEdit && calendarEvent.free_busy_status && !timeOff"
              class="flex items-center gap-2.5 px-4.5 py-2"
            >
              <span
                class="lucide-briefcase icon text-ink-gray-5 size-4 shrink-0"
                aria-hidden="true"
              />
              <span class="text-ink-gray-7 text-sm">{{ __(calendarEvent.free_busy_status) }}</span>
            </div>

            <div
              v-if="calendarEvent.privacy && !timeOff"
              class="flex items-center gap-2.5 px-4.5 py-2"
            >
              <span class="lucide-lock icon text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
              <span class="text-ink-gray-7 text-sm">{{ __(calendarEvent.privacy) }}</span>
            </div>

            <div v-if="organizerEmail" class="flex items-center gap-2.5 px-4.5 py-2">
              <span class="lucide-user icon text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
              <span class="text-ink-gray-7 min-w-0 truncate text-sm">{{ organizerEmail }}</span>
            </div>

            <div
              v-if="eventCalendar?.calendar_name && !isFromFrappe(calendarEvent)"
              class="flex items-center gap-2.5 px-4.5 py-2"
            >
              <span class="grid size-4 shrink-0 place-items-center">
                <span class="size-2.5 rounded-full" :style="{ backgroundColor: dotColor }" />
              </span>
              <span class="text-ink-gray-7 min-w-0 truncate text-sm">
                {{ eventCalendar.calendar_name }}
              </span>
            </div>

            <div
              v-if="isFromFrappe(calendarEvent) && calendarEvent.approver"
              class="flex items-center gap-2.5 px-4.5 py-2"
            >
              <Tooltip :text="__('Leave approver')">
                <span
                  class="lucide-user-check icon text-ink-gray-5 size-4 shrink-0"
                  aria-hidden="true"
                />
              </Tooltip>
              <span class="text-ink-gray-7 min-w-0 truncate text-sm">
                {{ calendarEvent.approver }}
              </span>
            </div>
          </div>

          <div v-if="variant !== 'sheet' && orderedParticipants.length" class="border-t" />

          <div
            v-if="orderedParticipants.length"
            class="flex flex-col"
            :class="variant === 'sheet' ? 'pb-2' : 'py-2'"
          >
            <button
              v-if="variant === 'sheet'"
              class="active:bg-surface-gray-1 flex items-center gap-2.5 px-4.5 py-2 text-left"
              @click="openParticipants"
            >
              <span class="lucide-users icon text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
              <div class="text-ink-gray-7 min-w-0 flex-1 truncate text-sm">
                {{ participantSummary
                }}<span v-if="responseSummary" class="text-ink-gray-6">
                  ({{ responseSummary }})</span
                >
              </div>
              <div class="flex shrink-0 items-center">
                <Avatar
                  v-for="p in rowParticipants"
                  :key="p.email"
                  :image="p.user_image"
                  :label="p._name || p.email"
                  size="sm"
                  class="-ml-2 ring-1 ring-outline-gray-2 first:ml-0"
                />
              </div>
              <span
                class="lucide-chevron-right icon text-ink-gray-5 size-4 shrink-0"
                aria-hidden="true"
              />
            </button>
            <template v-else>
              <div class="flex items-center gap-2.5 px-4.5 py-2">
                <span
                  class="lucide-users icon text-ink-gray-5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <div class="text-ink-gray-7 min-w-0 flex-1 truncate text-sm">
                  {{ participantSummary
                  }}<span v-if="responseSummary" class="text-ink-gray-6">
                    ({{ responseSummary }})</span
                  >
                </div>
                <Button
                  v-if="participantsToEmail.length"
                  variant="ghost"
                  class="-my-1.5 shrink-0"
                  :tooltip="__('Email participants')"
                  @click="emit('emailParticipants', participantsToEmail)"
                >
                  <span class="lucide-mail icon text-ink-gray-5 size-4" aria-hidden="true" />
                </Button>
              </div>
              <div class="space-y-2 pb-2 pl-11 pr-4.5 pt-1">
                <EventParticipantList
                  :participants="visibleParticipants"
                  :dont-show-remove="true"
                />
                <button
                  v-if="
                    !showAllParticipants && orderedParticipants.length > VISIBLE_PARTICIPANT_COUNT
                  "
                  class="text-ink-gray-6 hover:text-ink-gray-8 flex items-center gap-2.5 pb-0.5 pt-1 text-sm"
                  @click="showAllParticipants = true"
                >
                  <span class="lucide-more-horizontal icon size-3.5 shrink-0" aria-hidden="true" />
                  {{ __('See all participants') }}
                </button>
              </div>
            </template>
          </div>

          <EventBookingLink
            v-if="!isMobile && bookedEventId"
            :event-id="bookedEventId"
            @opened="emit('close')"
          />

          <template v-if="calendarEvent.description">
            <div v-if="!isFromFrappe(calendarEvent)" class="border-t" />

            <div
              class="flex items-start gap-2.5 px-4.5"
              :class="isFromFrappe(calendarEvent) ? 'pb-2' : 'py-4'"
            >
              <span
                class="lucide-text icon text-ink-gray-5 mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              <div class="text-ink-gray-7 min-w-0 flex-1 text-sm leading-normal">
                <div
                  v-if="isHtmlDescription"
                  class="break-words [&_a]:text-ink-blue-6 [&_a]:hover:underline [&_p]:m-0"
                  v-html="sanitizedDescription"
                />
                <LinkifiedText v-else :text="calendarEvent.description" />
              </div>
            </div>
          </template>

          <div
            v-if="eventCalendar?.calendar_name && isFromFrappe(calendarEvent)"
            class="flex items-center gap-2.5 px-4.5"
            :class="[
              calendarEvent.description && 'pt-2',
              variant === 'sheet' || mayApproveLeave ? 'pb-2' : 'pb-4',
            ]"
          >
            <span class="grid size-4 shrink-0 place-items-center">
              <span class="size-2.5 rounded-full" :style="{ backgroundColor: dotColor }" />
            </span>
            <span class="text-ink-gray-7 min-w-0 truncate text-sm">
              {{ eventCalendar.calendar_name }}
            </span>
          </div>
        </div>

        <template v-if="mayApproveLeave">
          <div class="shrink-0 px-4.5 pt-2" :class="variant === 'sheet' ? 'pb-1' : 'pb-3'">
            <Button
              variant="solid"
              :size="variant === 'sheet' ? 'lg' : 'sm'"
              class="w-full"
              :label="__('Approve')"
              :loading="isApprovingLeave"
              :disabled="isActingOnLeave"
              @click="approveLeave"
            />
          </div>
        </template>

        <div v-if="askedToReply" class="shrink-0 border-t" />
        <div
          v-if="askedToReply"
          class="flex shrink-0 flex-col gap-2 px-4.5 pt-3"
          :class="variant === 'sheet' ? 'pb-1' : 'pb-3'"
        >
          <ConflictNote v-if="conflicts.length" :conflicts="conflicts" />
          <span class="text-ink-gray-6 text-sm">{{ __('Going?') }}</span>
          <TabButtons
            class="w-full [&>div>[data-slot=tab-button]]:flex-1 [&>div]:w-full [&_[data-slot=tab-button]>span]:w-full"
            :size="variant === 'sheet' ? 'md' : 'sm'"
            :model-value="userResponse"
            :options="RSVP_OPTIONS"
            @update:model-value="handleSetResponse"
          />
        </div>
      </div>

      <div
        v-else
        key="participants"
        class="flex min-h-0 flex-1 flex-col pb-[calc(env(safe-area-inset-bottom)+0.5rem)]"
      >
        <div class="flex h-12 shrink-0 items-center gap-2 px-3">
          <Button variant="ghost" :tooltip="__('Back')" @click="backToEvent">
            <span class="lucide-chevron-left icon size-3.5 text-ink-gray-7" aria-hidden="true" />
          </Button>
          <h3 class="text-ink-gray-8 min-w-0 truncate text-md font-semibold">
            {{ __('Participants') }}
          </h3>
          <span v-if="responseSummary" class="text-ink-gray-6 truncate text-sm">
            ({{ responseSummary }})
          </span>
        </div>
        <div
          class="min-h-0 flex-1 overflow-y-auto px-4.5 pb-4 pt-1 [mask-image:linear-gradient(to_bottom,black_calc(100%-16px),transparent)]"
        >
          <div class="space-y-3">
            <EventParticipantList :participants="orderedParticipants" :dont-show-remove="true" />
          </div>
        </div>
        <template v-if="participantsToEmail.length">
          <div class="shrink-0 px-4.5 pb-1 pt-2">
            <Button
              variant="subtle"
              :size="variant === 'sheet' ? 'lg' : 'md'"
              class="w-full"
              @click="emit('emailParticipants', participantsToEmail)"
            >
              <template #prefix>
                <span class="lucide-mail size-4" aria-hidden="true" />
              </template>
              {{ __('Email participants') }}
            </Button>
          </div>
        </template>
      </div>
    </Transition>

    <RecurringScopeModal
      v-model="showDeleteScopeModal"
      v-bind="deleteScopeModalProps"
      @confirm="deleteScope"
    />
    <RecurringScopeModal
      v-model="showRsvpScopeModal"
      v-bind="rsvpScopeModalProps"
      @confirm="(scope) => submitResponse(pendingResponse, scope)"
    />
    <AdaptiveDialog
      v-model:open="showNotifyModal"
      v-bind="NOTIFY_DELETE_OPTIONS"
      :actions="notifyActions((notify) => pendingDelete?.(notify), isMobile)"
    />
  </div>
</template>

<style scoped>
.slide-forward-enter-active,
.slide-forward-leave-active,
.slide-back-enter-active,
.slide-back-leave-active {
  transition: transform 200ms ease;
}
.slide-forward-leave-active,
.slide-back-leave-active {
  position: absolute;
  inset: 0;
}
.slide-forward-enter-from {
  transform: translateX(100%);
}
.slide-forward-leave-to {
  transform: translateX(-100%);
}
.slide-back-enter-from {
  transform: translateX(-100%);
}
.slide-back-leave-to {
  transform: translateX(100%);
}
@media (prefers-reduced-motion: reduce) {
  .slide-forward-enter-active,
  .slide-forward-leave-active,
  .slide-back-enter-active,
  .slide-back-leave-active {
    transition: none;
  }
}
</style>
