<script setup lang="ts">
import { useEventListener, useMediaQuery, useMutationObserver, useNow } from '@vueuse/core'
import type { Dayjs } from 'dayjs/esm'
import {
  Button,
  Dropdown,
  TabButtons,
  toast,
  useKeyboardShortcut,
  type KeyboardShortcutCombo,
} from 'frappe-ui'
import {
  Calendar,
  CalendarActiveEvent,
  calendarDaySpan,
  type CalendarCellClickData,
  type CalendarMode,
} from 'frappe-ui/experimental'
import {
  computed,
  nextTick,
  onMounted,
  onScopeDispose,
  reactive,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { useRoute, useRouter, type LocationQueryValue } from 'vue-router'

import { api, useMutation, useQuery } from '@/api'
import type {
  CalendarEvent,
  EventCalendar,
  FrappeEvent,
  SearchCalendarEventsWithSharedInput,
} from '@/apps/calendar/client/generated'
import AppSidebar from '@/apps/calendar/components/AppSidebar.vue'
import DatesFirstDialog from '@/apps/calendar/components/DatesFirst/DatesFirstDialog.vue'
import type { DatesFirstStart, Kind } from '@/apps/calendar/components/DatesFirst/kinds'
import type { EditedEvent } from '@/apps/calendar/components/DatesFirst/useEventUpdate'
import EventDetail from '@/apps/calendar/components/EventDetail.vue'
import EventPopover from '@/apps/calendar/components/EventPopover.vue'
import FrappeConnectDialog from '@/apps/calendar/components/FrappeConnectDialog.vue'
import EventDetailSheet from '@/apps/calendar/components/mobile/EventDetailSheet.vue'
import MobileCalendar from '@/apps/calendar/components/mobile/MobileCalendar.vue'
import MobileSearch from '@/apps/calendar/components/mobile/MobileSearch.vue'
import RecurringScopeModal from '@/apps/calendar/components/Modals/RecurringScopeModal.vue'
import QuickCreate from '@/apps/calendar/components/QuickCreate.vue'
import TimeOffGround from '@/apps/calendar/components/TimeOffGround.vue'
import { TIME_OFF_HOURS, timeOffIcons } from '@/apps/calendar/components/timeOffIcons'
import { openBookingPageForm } from '@/apps/calendar/composables/bookingPageForm'
import { useCalendarSearchFilters } from '@/apps/calendar/composables/useCalendarSearchFilters'
import { useEmailParticipants } from '@/apps/calendar/composables/useEmailParticipants'
import { useGuestCopy } from '@/apps/calendar/composables/useGuestCopy'
import {
  isQuickRow,
  QUICK_HELD_ID,
  QUICK_ROW_ID,
  useQuickCreate,
} from '@/apps/calendar/composables/useQuickCreate'
import { userStore } from '@/apps/calendar/stores/user'
import { raiseToast } from '@/apps/calendar/utils'
import {
  canEditEvent,
  calendarColor as colorOf,
  defaultCalendar,
  drawnAsDraft,
  FRAPPE_ACCOUNT,
  FRAPPE_HOLIDAYS,
  FRAPPE_LEAVE,
  isFromFrappe,
  onShownCalendar,
} from '@/apps/calendar/utils/calendars'
import { draggedDuration, fromEventZone, shiftedMasterStart } from '@/apps/calendar/utils/datetime'
import dayjs from '@/apps/calendar/utils/dayjs'
import { monthGridSpan } from '@/apps/calendar/utils/dayRange'
import {
  eventRowId,
  sameEvent,
  serverEventId,
  type EventIdentity,
} from '@/apps/calendar/utils/eventIdentity'
import {
  awaitsReply,
  eventPeople,
  eventPlace,
  eventRowDescription,
  givesTimeBack,
} from '@/apps/calendar/utils/eventMeta'
import { eventLastDay, isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import { gridEventFields, type GridEvent } from '@/apps/calendar/utils/eventWrite'
import { weekSpanLabel } from '@/apps/calendar/utils/format'
import { organisedByNote } from '@/apps/calendar/utils/guestCopy'
import { rememberCalendarView } from '@/apps/calendar/utils/lastView'
import {
  isViewRoute,
  modeForRoute,
  routeDate,
  routeForMode,
  routeForView,
  viewForRoute,
  type MobileView,
} from '@/apps/calendar/utils/mobileView'
import type { NewEventDraft } from '@/apps/calendar/utils/newEventDraft'
import {
  invitesOthers,
  notifyActions,
  notifyUpdateModal,
} from '@/apps/calendar/utils/notifyActions'
import { reanchoredRule } from '@/apps/calendar/utils/recurrence'
import {
  isFirstOccurrence,
  scopeOptions,
  type RecurringScope,
} from '@/apps/calendar/utils/recurringScope'
import { isOwnTimeOff, isTimeOff, TIME_OFF } from '@/apps/calendar/utils/timeOff'
import { weekStart } from '@/apps/calendar/utils/weekStart'
import { useScreenSize } from '@/composables/useScreenSize'
import { refusalText } from '@/platform/feedback'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useFrappeAccount } from '@/platform/frappe-account'
import { LoadFailed } from '@/platform/load-failed'
import { appDocumentTitle, usePageTitle } from '@/platform/page-meta'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'
import { useRootStore } from '@/stores/root'

const store = userStore()
const organisedElsewhere = useGuestCopy()
const { participantIdentities } = store
const { isMobile } = useScreenSize()

const route = useRoute()
const router = useRouter()

const calendarRef = useTemplateRef('calendar')

const mobileDate = ref(routeDate(route.params).format('YYYY-MM-DD'))
const mobileView = ref<MobileView>(viewForRoute(route.name))

const now = useNow({ interval: 30_000 })

const anchorMonth = computed(() => {
  if (isMobile.value) return dayjs(mobileDate.value)
  const calendar = calendarRef.value
  if (calendar?.currentYear == null || calendar.currentMonth == null) return routeDate(route.params)
  return dayjs().year(calendar.currentYear).month(calendar.currentMonth)
})

const pageTitle = computed(() => {
  if (isMobile.value) return dayjs(mobileDate.value).format('MMMM YYYY')
  return calendarRef.value?.currentMonthYear || __('Frappe Calendar')
})

usePageTitle(() => appDocumentTitle(pageTitle.value, 'Calendar'))

watch([mobileDate, mobileView], ([date, view], [previousDate]) => {
  if (!isMobile.value || !isViewRoute(route.name)) return

  const day = dayjs(date)
  const name = routeForView(view)
  const params = {
    accountId: store.accountId,
    year: String(day.year()),
    month: String(day.month() + 1),
    day: String(day.date()),
  }
  if (route.name !== name || route.params.day !== params.day || route.params.month !== params.month)
    router.replace({ name, params, query: route.query })

  if (previousDate && !day.isSame(dayjs(previousDate), 'month')) events.refetch().catch(() => {})
})

watch(
  () => `${String(route.name)}|${route.params.year}|${route.params.month}|${route.params.day}`,
  () => {
    if (!isMobile.value || !isViewRoute(route.name)) return
    const date = routeDate(route.params).format('YYYY-MM-DD')
    if (date !== mobileDate.value) mobileDate.value = date
    mobileView.value = viewForRoute(route.name)
  },
)

watch(
  () => [
    calendarRef.value?.currentYear,
    calendarRef.value?.currentMonth,
    calendarRef.value?.currentDay,
  ],
  ([year, month]) => {
    if (year == null || month == null) return
    setRoute()
  },
)

watch(
  () => calendarRef.value?.activeView,
  (view) => {
    if (view && routeForMode(view) !== route.name) setRoute()
  },
)

watch(
  () => store.accountId,
  () => {
    reloadEvents()
  },
)

const setRoute = () => {
  const calendar = calendarRef.value
  if (!calendar || calendar.currentDay == null) return
  const { currentYear: year, currentMonth: month, currentDay: day, activeView: view } = calendar

  const target = dayjs().year(year).month(month).date(day)
  const name = routeForMode(view)
  const accountId = route.params.accountId

  const unit = view === 'Day' ? 'day' : view === 'Week' ? 'week' : 'month'

  const location = dayjs().isSame(target, unit)
    ? { name, params: { accountId }, query: route.query }
    : { name, params: { accountId, year, month: month + 1, day }, query: route.query }

  const { year: y, month: m, day: d } = route.params
  const current = y && m && d ? dayjs(`${y}-${m}-${d}`, 'YYYY-M-D') : dayjs()
  if (modeForRoute(route.name) === view && current.isSame(target, unit)) router.replace(location)
  else router.push(location)
}

const applyRoute = () => {
  const calendar = calendarRef.value
  if (!calendar) return

  const view = modeForRoute(route.name)
  if (view && calendar.activeView !== view) calendar.activeView = view

  const { year, month, day } = route.params
  const date = year && month && day ? dayjs(`${year}-${month}-${day}`, 'YYYY-M-D') : dayjs()
  if (!date.isValid()) return
  if (
    date.year() !== calendar.currentYear ||
    date.month() !== calendar.currentMonth ||
    date.date() !== calendar.currentDay
  )
    calendar.setCalendarDate(date.toDate())
}

onMounted(() => {
  applyRoute()
  if (isMobile.value) events.refetch().catch(() => {})
  openNewEventFromRoute(route.query.new)
})

watch(
  () => `${String(route.name)}|${route.params.year}|${route.params.month}|${route.params.day}`,
  () => applyRoute(),
)

watch(() => route.name, rememberCalendarView, { immediate: true })

type FetchedEvent = CalendarEvent & Partial<Pick<FrappeEvent, 'may_act' | 'approver'>>
type FetchedRow = ReturnType<typeof transformEvent>
type EventRow = ReturnType<typeof withCalendarColor>

const transformEvent = (event: FetchedEvent) => {
  const isAllDay = isAllDayEvent(event)

  const start = isAllDay ? dayjs(event.start) : fromEventZone(event.start, event.time_zone)
  const end = start.add(dayjs.duration(event.duration || 'PT0S'))
  const lastDay = isAllDay ? (eventLastDay(start, event.duration, true) ?? start) : end

  return {
    ...event,
    id: eventRowId(event),
    event_id: event.id,
    title: event.title || __('Untitled event'),
    actualTitle: event.title,
    fromDate: start.format('YYYY-MM-DD'),
    toDate: lastDay.format('YYYY-MM-DD'),
    fromTime: start.format('HH:mm'),
    toTime: end.format('HH:mm'),
    role: getEventRole(event),
    isAllDay,
    isFullDay: isAllDay,
    isDraft: drawnAsDraft(event),
    venue: eventPlace(event),
    participant: eventPeople(event),
    isDeclined: givesTimeBack(event, isOwnEmail),
    isUnanswered: awaitsReply(event, isOwnEmail),
  }
}

const isOwnEmail = (email: string) =>
  !!participantIdentities.data?.some((id) => id.email === email?.replace('mailto:', ''))

const getEventRole = (event: FetchedEvent) => {
  if (participantIdentities.data?.some((id) => id.email === event.organizer.replace('mailto:', '')))
    return 'Organizer'
  if (
    participantIdentities.data?.some((id) =>
      event.participants?.some((p) => p.email.replace('mailto:', '') === id.email),
    )
  )
    return 'Attendee'
  return 'Viewer'
}

const { calendars } = store

const onVisibleCalendar = computed(() => onShownCalendar(calendars.data))
watch(
  () => calendars.error,
  (error) => error && raiseToast(refusalText(error, __('Could not load calendars')), 'error'),
)

const calendarColor = (name: string) => colorOf(calendars.data, name)

const visibleRange = ref<{ view: string; startDate: string; endDate: string } | null>(null)

const AGENDA_MONTHS = 3

let fetchedRange: { from: string; to: string } | null = null

const windowFor = (anchor: Dayjs) => {
  const first = anchor.startOf('month')
  return {
    from: first.subtract(1, 'month').subtract(1, 'week'),
    to: first.add(AGENDA_MONTHS, 'month').endOf('month').add(1, 'week'),
  }
}

const events = useQuery(api.calendar.events.sharedWindow, () => {
  if (!store.accountId) return false
  const { from, to } = windowFor(anchorMonth.value)
  fetchedRange = { from: from.format('YYYY-MM-DD'), to: to.format('YYYY-MM-DD') }
  return {
    account: store.accountId,
    from_date: from.utc().format('YYYY-MM-DD[T]HH:mm:ss[Z]'),
    to_date: to.utc().format('YYYY-MM-DD[T]HH:mm:ss[Z]'),
    time_zone: userTimeZone(),
  }
})
async function retryEvents() {
  if (calendars.error) await calendars.refetch()
  await Promise.all([events.refetch(), todayEvents.refetch()])
}
const heldRows = shallowRef<FetchedRow[]>()
watch(
  () => events.data,
  (data) => {
    if (data) heldRows.value = data.map(transformEvent)
  },
  { immediate: true },
)
watch(
  () => store.accountId,
  () => (heldRows.value = undefined),
)
const { connectedAs: frappeConnectedAs } = useFrappeAccount()
useQuery(api.calendar.bookingPages.list, () => (isMobile.value ? {} : false))
const frappeEvents = useQuery(api.calendar.frappeAccount.events, () => {
  if (!store.accountId || !frappeConnectedAs.value) return false
  const { from, to } = windowFor(anchorMonth.value)
  return { from: from.format('YYYY-MM-DD'), to: to.format('YYYY-MM-DD') }
})
const heldFrappeRows = shallowRef<FetchedRow[]>([])
watch(
  () => frappeEvents.data,
  (data) => {
    if (data) heldFrappeRows.value = data.map(transformEvent)
  },
  { immediate: true },
)
watch(frappeConnectedAs, (connected) => {
  if (!connected) heldFrappeRows.value = []
})
const eventRows = computed(() => heldRows.value && [...heldRows.value, ...heldFrappeRows.value])
const todayEvents = useQuery(api.calendar.events.sharedWindow, () => {
  if (!store.accountId) return false
  const start = dayjs(now.value).startOf('day')
  return {
    account: store.accountId,
    from_date: start.utc().format('YYYY-MM-DD[T]HH:mm:ss[Z]'),
    to_date: start.endOf('day').utc().format('YYYY-MM-DD[T]HH:mm:ss[Z]'),
    time_zone: userTimeZone(),
  }
})
const todayRows = computed(() => todayEvents.data?.map(transformEvent))

const reloadEvents = () => {
  events.refetch().catch(() => {})
  todayEvents.refetch().catch(() => {})
}

const withCalendarColor = (event: FetchedRow) => {
  const row = { ...event, color: calendarColor(event.calendars[0]?.calendar) }
  if (isFromFrappe(event)) return { ...row, type: event.calendars[0]?.calendar_id }
  if (!isTimeOff(event)) return row
  return { ...row, type: row.isAllDay ? TIME_OFF : TIME_OFF_HOURS }
}

const holidaysShown = computed(
  () =>
    !!frappeConnectedAs.value &&
    !!calendars.data?.some(
      (calendar) => calendar.visible && calendar.name === `${FRAPPE_ACCOUNT}|${FRAPPE_HOLIDAYS}`,
    ),
)
const yearsOnShow = computed(() => {
  if (isMobile.value) {
    const { first, last } = monthGridSpan(mobileDate.value)
    return [...new Set([first.slice(0, 4), last.slice(0, 4)])]
  }
  const range = visibleRange.value
  if (!range) return []
  return [...new Set([range.startDate.slice(0, 4), range.endDate.slice(0, 4)])]
})
const daysOffQuery = (index: number) =>
  useQuery(api.calendar.frappeAccount.leaveDaysOff, () => {
    const year = yearsOnShow.value[index]
    return holidaysShown.value && year ? { year } : false
  })
const daysOffInYears = [daysOffQuery(0), daysOffQuery(1)]
const dayOffRows = computed(() =>
  daysOffInYears
    .flatMap((year) => year.data?.days_off ?? [])
    .map((day) => ({ fromDate: day, toDate: day, isAllDay: true })),
)

const takesTheDay = (row: {
  account?: string
  status?: string | null
  keywords?: string[] | null
}) => isOwnTimeOff(row, store.accountId) || (isFromFrappe(row) && row.status !== 'Tentative')

const eventsPending = computed(() => events.isFetching || (!eventRows.value && !events.error))

const isSearchRoute = computed(() => route.name === 'calendar-search')
const searchText = computed(() => String(route.query.q ?? '').trim())
const searchFilters = useCalendarSearchFilters()

const SEARCH_RESULT_LIMIT = 50

const searchInput = ref<SearchCalendarEventsWithSharedInput | false>(false)
const eventSearch = useQuery(api.calendar.events.search, searchInput)
const searchEventRows = computed(() => eventSearch.data?.map(transformEvent))
watch(
  () => eventSearch.status,
  (status) => {
    if (status !== 'pending') searchSettled.value = true
    if (eventSearch.error)
      raiseToast(refusalText(eventSearch.error, __('Could not search events')), 'error')
  },
)

const searchWords = computed(() => searchText.value.trim())
const searchAsked = computed(() => !!searchWords.value || searchFilters.isNarrowed.value)
const searchSettled = ref(true)

watch(
  () =>
    JSON.stringify([
      isSearchRoute.value,
      searchWords.value,
      searchFilters.params.value,
      store.accountId,
    ]),
  (_value, _previous, onCleanup) => {
    searchInput.value = false
    if (!isSearchRoute.value) return
    if (!searchAsked.value) {
      searchSettled.value = true
      return
    }
    searchSettled.value = false
    const timer = setTimeout(() => {
      searchInput.value = {
        account: store.accountId,
        text: searchWords.value,
        limit: SEARCH_RESULT_LIMIT,
        time_zone: userTimeZone(),
        filters: searchFilters.params.value,
      }
    }, 180)
    onCleanup(() => clearTimeout(timer))
  },
  { immediate: true },
)

const searchRows = computed(() =>
  isSearchRoute.value && Array.isArray(searchEventRows.value) ? searchEventRows.value : [],
)

const setSearchText = (q: string) =>
  router.replace({ query: { ...route.query, q: q || undefined } })

const visibleEvents = computed(
  () => eventRows.value?.filter(onVisibleCalendar.value).map(withCalendarColor) || [],
)

const visibleTodayEvents = computed(
  () => todayRows.value?.filter(onVisibleCalendar.value).map(withCalendarColor) || [],
)

const showEditEvent = ref(false)
const editKey = ref(0)
const EDIT_START = { day: new Date(), kind: 'event' as const }

const event = reactive<{ calendarEvent?: EditedEvent; [key: string]: unknown }>({})

const withActualTitle = <T extends { actualTitle?: string }>(event: T) => ({
  ...event,
  title: event.actualTitle,
})

const SLOT_TIME_FORMATS = ['h:mm a', 'h a', 'HH:mm']

interface OpenRequest {
  calendarEvent?:
    | (EventIdentity & {
        id?: string | number
        actualTitle?: string
        calendars?: EventCalendar[]
      })
    | null
  date?: Date | string
  time?: string | null
  isFullDay?: boolean
}

const handleOpenEvent = async (e: OpenRequest) => {
  if (!e.calendarEvent) {
    const time = !e.isFullDay && e.time ? dayjs(e.time, SLOT_TIME_FORMATS).format('HH:mm') : null
    return openDatesFirst({
      day: dayjs(e.date).toDate(),
      time,
      allDay: e.isFullDay === true,
      kind: 'event',
    })
  }
  if (e.calendarEvent && !canEditEvent(e.calendarEvent, calendars.data)) return
  if (isMobile.value) await closeEventDetail()
  Object.keys(event).forEach((key) => delete event[key])
  Object.assign(event, e, e.calendarEvent && { calendarEvent: withActualTitle(e.calendarEvent) })
  editKey.value += 1
  showEditEvent.value = true
  if (isMobile.value) return

  await closeEventDetail()

  const opened = e.calendarEvent
  const editing = opened && serverEventId(opened)
  if (editing && route.query.edit !== editing)
    router.replace({
      query: {
        ...route.query,
        edit: editing,
        editRecurrence: opened.recurrence_id || undefined,
        account: opened.account,
      },
    })
}

const selectedCalendarEvent = ref<EventRow | null>(null)

const {
  slot: quickSlot,
  anchor: quickAnchor,
  opened: quickOpened,
  rows: quickRows,
  open: openQuick,
  close: closeQuick,
  hold: holdQuick,
  release: releaseQuick,
  moveTo: moveQuick,
  draft: quickDraft,
} = useQuickCreate(() => colorOf(store.calendars.data, `${FRAPPE_ACCOUNT}|${FRAPPE_LEAVE}`))

const gridEvents = computed(() => [...visibleEvents.value, ...quickRows.value])

let popoverOpenAtPress = false
useEventListener(
  window,
  'pointerdown',
  () => (popoverOpenAtPress = !!cardAnchor.value || !!quickSlot.value),
  { capture: true },
)

const quickDefault = () => {
  const fallback = defaultCalendar(store.calendars.data)
  if (!fallback) return undefined
  const calendar = `${store.accountId}|${fallback.id}`
  return { calendar, color: colorOf(store.calendars.data, calendar) }
}

const openQuickCreate = (e: CalendarCellClickData) => {
  if (popoverOpenAtPress) return
  if (!store.organizerIdentity) return handleOpenEvent(e)
  const cell = e.e?.currentTarget instanceof Element ? e.e.currentTarget : null
  openQuick(
    {
      date: dayjs(e.date).format('YYYY-MM-DD'),
      time: !e.isFullDay && e.time ? dayjs(e.time, SLOT_TIME_FORMATS).format('HH:mm') : null,
      allDay: e.isFullDay === true,
    },
    cell,
    quickDefault(),
  )
}

const quickSaved = async () => {
  await Promise.all([events.refetch(), todayEvents.refetch()]).catch(() => {})
  closeQuick()
}

const quickCreate = useTemplateRef('quickCreate')
const keepQuickDraft = async () => {
  const keeping = quickCreate.value?.keepAsDraft()
  if (!keeping) return
  holdQuick()
  if (await keeping) await Promise.all([events.refetch(), todayEvents.refetch()]).catch(() => {})
  releaseQuick()
}

const quickMoreOptions = ({
  kind,
  ...extras
}: Pick<NewEventDraft, 'participants' | 'meet'> & { kind: Kind }) => {
  const made = quickSlot.value
  if (!made) return
  const draft = { ...quickDraft(), ...extras }
  closeQuick()
  openDatesFirst({
    day: dayjs(made.date).toDate(),
    time: made.isAllDay ? null : made.startTime,
    allDay: made.isAllDay,
    kind,
    draft,
    switchable: true,
  })
}

const quickSide = computed((): 'bottom' | 'left' =>
  visibleRange.value?.view === 'Day' ? 'bottom' : 'left',
)

watch(visibleRange, () => {
  const made = quickSlot.value
  if (!made) return
  if (onPage(made.date)) anchorQuickToPill()
  else closeQuick()
})

const onPage = (date: string) => {
  const range = visibleRange.value
  return !!range && date >= range.startDate && date <= range.endDate
}

let quickAnchorRun = 0
const anchorQuickToPill = async () => {
  const run = (quickAnchorRun += 1)
  CalendarActiveEvent.value = QUICK_ROW_ID
  for (let frame = 0; frame < ANCHOR_FRAMES; frame += 1) {
    await nextTick()
    const pill = activePill()
    if (pill && quickSlot.value) quickAnchor.value = pill
    await new Promise(requestAnimationFrame)
    if (run !== quickAnchorRun || !quickSlot.value) return
    if (frame >= 2 && quickAnchor.value?.isConnected) break
  }
  quickAnchor.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
watch(
  () => [
    quickOpened.value,
    quickSlot.value?.isAllDay,
    quickSlot.value?.date,
    quickSlot.value?.kind,
  ],
  () => {
    const made = quickSlot.value
    if (!made) return
    if (onPage(made.date)) return anchorQuickToPill()
    calendarRef.value?.setCalendarDate(made.date)
  },
)
watch(quickSlot, (made) => {
  if (!made && CalendarActiveEvent.value === QUICK_ROW_ID) CalendarActiveEvent.value = ''
})

const handleEventClick = ({ calendarEvent }: { calendarEvent: EventIdentity }) =>
  router.replace({
    query: {
      ...route.query,
      event: serverEventId(calendarEvent),
      recurrence: calendarEvent.recurrence_id || undefined,
      account: calendarEvent.account,
    },
  })

const railOpen = ref<{ id?: string; recurrence?: string; account?: string } | null>(null)

const railEvent = computed(() => {
  if (!railOpen.value) return null
  const { id, recurrence, account } = railOpen.value
  const linked = findLinkedEvent([todayRows.value, eventRows.value], id, recurrence, account)
  return linked && withCalendarColor(linked)
})

const openEvent = computed(() => selectedCalendarEvent.value ?? railEvent.value)

const closeEventDetail = () => {
  railOpen.value = null
  if (!route.query.event) return Promise.resolve()
  const { event: _event, recurrence: _recurrence, account: _account, ...query } = route.query
  return router.replace({ query })
}

const editFromDetail = () => handleOpenEvent({ calendarEvent: openEvent.value })

const splitYear = (title: string) => {
  const match = /^(.*?)[,\s]*(\d{4})$/.exec(title || '')
  if (!match || /\d{4}/.test(match[1])) return { label: title, year: '' }
  return { label: match[1], year: match[2] }
}

const roomyHeader = useMediaQuery('(min-width: 1280px)')
const labelledCreate = useMediaQuery('(max-width: 767px), (min-width: 832px)')
const newButton = computed(() =>
  labelledCreate.value
    ? { iconLeft: 'lucide-calendar-plus', label: __('Create') }
    : { icon: 'lucide-calendar-plus', 'aria-label': __('Create') },
)

type ViewMode = { label: string; value: CalendarMode; iconLeft: string }

const viewTabs = (modes: ViewMode[]) => modes.map((mode) => ({ ...mode, label: __(mode.label) }))

const pickView = (
  modes: ViewMode[],
  picked: string | number,
  pick: (view: CalendarMode) => void,
) => {
  const mode = modes.find(({ value }) => value === picked)
  if (mode) pick(mode.value)
}

const viewMenu = (modes: ViewMode[], active: CalendarMode, pick: (view: CalendarMode) => void) =>
  viewTabs(modes).map((mode) => ({
    label: mode.label,
    icon: mode.iconLeft,
    selected: mode.value === active,
    onClick: () => pick(mode.value),
  }))

let rangeSettle: ReturnType<typeof setTimeout> | null = null

watch(visibleRange, (range) => {
  if (!range) return
  if (rangeSettle) clearTimeout(rangeSettle)
  rangeSettle = setTimeout(() => {
    rangeSettle = null
    if (!visibleRange.value) return

    const wanted = windowFor(anchorMonth.value)
    const from = wanted.from.format('YYYY-MM-DD')
    const to = wanted.to.format('YYYY-MM-DD')
    if (fetchedRange && fetchedRange.from === from && fetchedRange.to === to) return

    events.refetch().catch(() => {})
  })
})

const headerTitle = (title: string) => {
  const range = visibleRange.value
  if (range?.view !== 'Week') return splitYear(title)
  return weekSpanLabel(range.startDate, range.endDate)
}

const newEventDate = () => {
  const range = visibleRange.value
  if (!range) return new Date()

  const today = dayjs().format('YYYY-MM-DD')
  if (today >= range.startDate && today <= range.endDate) return new Date()

  const start = dayjs(range.startDate)
  return range.view === 'Month' ? start.add(1, 'week').startOf('month').toDate() : start.toDate()
}

const openTimeOff = (date: Date) => openDatesFirst({ day: date, kind: 'time-off' })

const showDatesFirst = ref(false)
const datesFirst = ref<{ key: number; start: DatesFirstStart } | null>(null)
const openDatesFirst = (start: DatesFirstStart) => {
  datesFirst.value = { key: (datesFirst.value?.key ?? 0) + 1, start }
  showDatesFirst.value = true
}

const openNewEventFromRoute = async (flag: unknown) => {
  if (!flag) return
  const { new: _new, ...query } = route.query
  await router.replace({ query })
  const date = isMobile.value ? dayjs(mobileDate.value).toDate() : newEventDate()
  if (flag === 'time-off') openTimeOff(date)
  else handleOpenEvent({ date })
}

watch(() => route.query.new, openNewEventFromRoute)

const unregisterPaletteGroups = useRootStore().registerPaletteGroups('calendar-view', [
  {
    commands: [
      {
        id: 'calendar-new-event',
        label: 'New event',
        enterHint: 'create event',
        icon: 'lucide-calendar-plus',
        keywords: ['create', 'add'],
        run: () => handleOpenEvent({ date: newEventDate() }),
      },
      {
        id: 'calendar-time-off',
        label: 'Time off',
        enterHint: 'add time off',
        icon: 'lucide-calendar-off',
        keywords: ['out of office', 'ooo', 'leave', 'holiday', 'vacation', 'away', 'busy'],
        run: () => openTimeOff(newEventDate()),
      },
      {
        id: 'calendar-new-booking-page',
        label: 'New booking page',
        enterHint: 'create booking page',
        icon: 'lucide-calendar-clock',
        keywords: ['create', 'add', 'booking', 'scheduling', 'appointment', 'link'],
        run: () => openBookingPageForm(),
      },
    ],
  },
])
onScopeDispose(unregisterPaletteGroups)

const showView = (view: CalendarMode) => {
  if (calendarRef.value) calendarRef.value.activeView = view
}

const calendarShortcut = (
  combo: KeyboardShortcutCombo,
  description: string,
  handler: () => void,
) => ({
  combo,
  description: __(description),
  group: __('Calendar'),
  enabled: () => !isMobile.value && !!calendarRef.value,
  handler,
})
useKeyboardShortcut([
  calendarShortcut('E', 'New event', () => handleOpenEvent({ date: newEventDate() })),
  calendarShortcut('T', 'Go to today', () => calendarRef.value?.setCalendarDate()),
  calendarShortcut('ArrowLeft', 'Previous', () => calendarRef.value?.decrement()),
  calendarShortcut('ArrowRight', 'Next', () => calendarRef.value?.increment()),
  calendarShortcut('D', 'Day view', () => showView('Day')),
  calendarShortcut('W', 'Week view', () => showView('Week')),
  calendarShortcut('M', 'Month view', () => showView('Month')),
  calendarShortcut('A', 'Agenda view', () => showView('Agenda')),
])

type PressedEvent = EventIdentity & { id?: string | number }

const toggleEventDetail = (
  calendarEvent: PressedEvent,
  anchor: Element | null = null,
  viaRail = false,
) => {
  if (isQuickRow(calendarEvent.id)) return
  clickedAnchor.value = anchor
  if (sameEvent(openEvent.value, calendarEvent)) return closeEventDetail()
  if (!viaRail) return handleEventClick({ calendarEvent })
  closeEventDetail()
  railOpen.value = {
    id: serverEventId(calendarEvent),
    recurrence: calendarEvent.recurrence_id || undefined,
    account: calendarEvent.account,
  }
}

const clickedAnchor = ref<Element | null>(null)
const cardAnchor = ref<Element | null>(null)

const PILL_SELECTOR = '.event, .calendar-row'
const gridRef = useTemplateRef<HTMLElement>('grid')

const pillOf = (e: Event) => (e.target instanceof Element ? e.target.closest(PILL_SELECTOR) : null)
const rowOf = (e: Event) => (e.currentTarget instanceof Element ? e.currentTarget : null)

const activePill = () => gridRef.value?.querySelector('.event.active, .calendar-row.active') ?? null

useMutationObserver(
  gridRef,
  () => {
    if (!quickSlot.value || quickAnchor.value?.isConnected) return
    const pill = activePill()
    if (pill) quickAnchor.value = pill
  },
  { childList: true, subtree: true },
)

const ANCHOR_FRAMES = 20
const ANCHOR_FRAME_CEILING = 180

const settledPill = async () => {
  for (let frame = 0; frame < ANCHOR_FRAME_CEILING; frame += 1) {
    const pill = activePill()
    if (pill) return pill
    if (frame >= ANCHOR_FRAMES && !events.isFetching) break
    await new Promise(requestAnimationFrame)
    if (!openEvent.value) return null
  }
  return activePill()
}

let anchorRun = 0

watch([openEvent, visibleRange], async ([open]) => {
  const run = (anchorRun += 1)
  if (!open || isMobile.value) {
    clickedAnchor.value = null
    cardAnchor.value = null
    return
  }
  await nextTick()
  if (!openEvent.value) return
  const settled = clickedAnchor.value?.isConnected ? clickedAnchor.value : await settledPill()
  if (run !== anchorRun || !openEvent.value) return
  cardAnchor.value = settled
  if (!cardAnchor.value) closeEventDetail()
})

const cardInGrid = computed(() => !!cardAnchor.value && !!gridRef.value?.contains(cardAnchor.value))

const cardSide = computed(() => {
  if (!cardInGrid.value) return 'right'
  const view = visibleRange.value?.view
  return view === 'Month' || view === 'Week' ? 'left' : 'bottom'
})

watch(openEvent, (open) => {
  CalendarActiveEvent.value = open?.id ?? ''
})

const openRow = ref('')

const openSearchResult = (row: EventIdentity) => {
  if (sameEvent(openEvent.value, row)) return closeEventDetail()
  handleEventClick({ calendarEvent: row })
}

const openEventRow = (event: PressedEvent, date: string) => {
  const key = `${String(event.id ?? '') + (event.recurrence_id ?? '')}@${date}`
  if (key === openRow.value) return closeEventDetail()
  openRow.value = key
  handleEventClick({ calendarEvent: event })
}

watch(selectedCalendarEvent, (open) => {
  if (!open) openRow.value = ''
})

const emailParticipants = useEmailParticipants({
  closeCard: closeEventDetail,
  isPhone: () => isMobile.value,
})

const findLinkedEvent = (
  sources: Array<FetchedRow[] | null | undefined>,
  id: unknown,
  recurrence: unknown,
  account: unknown = route.query.account || route.params.accountId,
) => {
  if (!id) return null
  const lists = sources.flatMap((data) => (data?.length ? [data] : []))
  for (const data of lists) {
    const own = matchLinkedEvent(
      data.filter((e) => e.account === account),
      id,
      recurrence,
    )
    if (own) return own
  }
  for (const data of lists) {
    const any = matchLinkedEvent(data, id, recurrence)
    if (any) return any
  }
  return null
}

const matchLinkedEvent = (data: FetchedRow[], id: unknown, recurrence: unknown) => {
  const rec = typeof recurrence === 'string' ? recurrence : ''
  const exact = data.find((e) => e.event_id === id && (e.recurrence_id ?? '') === rec)
  if (exact) return exact

  const instances = data.filter((e) => e.master_id === id)
  if (!instances.length) return null
  if (rec) return instances.find((e) => (e.recurrence_id ?? '') === rec) ?? null

  const { year, month, day } = route.params
  const routed = year && month && day ? dayjs(`${year}-${month}-${day}`, 'YYYY-M-D') : null
  if (!routed?.isValid()) return instances[0]

  const routedDay = routed.format('YYYY-MM-DD')
  return instances.find((e) => e.fromDate <= routedDay && routedDay <= e.toDate) ?? instances[0]
}

watch(
  [
    () => eventRows.value,
    () => todayRows.value,
    () => searchRows.value,
    () => route.query.event,
    () => route.query.recurrence,
  ],
  ([data, today, search, id, recurrence]) => {
    const linked = findLinkedEvent([data, today, search], id, recurrence)
    selectedCalendarEvent.value = linked && withCalendarColor(linked)
  },
  { immediate: true },
)

let closedEdit: LocationQueryValue | LocationQueryValue[] = null
watch(
  () => showEditEvent.value,
  (val) => {
    if (val) return
    closedEdit = route.query.edit ?? null
    if (route.query.edit) void clearEditQuery()
  },
)
function clearEditQuery() {
  const { edit: _edit, editRecurrence: _rec, account: _account, ...query } = route.query
  return router.replace({ query })
}

watch(
  [() => eventRows.value, () => route.query.edit, () => route.query.editRecurrence],
  ([data, id, recurrence]) => {
    if (!id) {
      closedEdit = null
      if (showEditEvent.value && event.calendarEvent) showEditEvent.value = false
      return
    }
    if (showEditEvent.value || id === closedEdit) return
    const match = findLinkedEvent([data], id, recurrence)
    if (!match) return
    if (isMobile.value) void clearEditQuery().then(() => handleOpenEvent({ calendarEvent: match }))
    else handleOpenEvent({ calendarEvent: match })
  },
  { immediate: true },
)

type DraggedEvent = GridEvent & {
  account?: string
  uid?: string
  event_id?: string
  master_id?: string
  master_start?: string
  recurrence_id?: string | null
  participants?: { email: string }[]
  isAllDay?: boolean
  isDraft?: boolean
  fromDateTime?: string
  toDateTime?: string
  masterTimeZone?: string
  startBeforeDrag?: string
}
const eventToBeUpdated = reactive<DraggedEvent>({})
const showRecurringEventModal = ref(false)
const updateScope = ref<RecurringScope>('series')
const showNotifyModal = ref(false)

let confirmed = false
const revertUpdate = () => calendarRef.value?.reloadEvents()

watch([showRecurringEventModal, showNotifyModal], ([recurring, notify]) => {
  if (!recurring && !notify && !confirmed) revertUpdate()
})

type DroppedEvent = DraggedEvent & {
  id?: string | number
  fromDate?: string
  toDate?: string
  fromTime?: string
  toTime?: string
  actualTitle?: string
  calendars?: EventCalendar[]
}

const handleUpdate = (e: DroppedEvent) => {
  if (e.id === QUICK_HELD_ID) return revertUpdate()
  if (e.id === QUICK_ROW_ID) {
    moveQuick(e)
    return anchorQuickToPill()
  }
  if (!canEditEvent(e, calendars.data)) {
    revertUpdate()
    return toast.info(__("This event can't be edited"))
  }
  if (organisedElsewhere(e)) {
    revertUpdate()
    return toast.info(organisedByNote(e))
  }
  Object.assign(eventToBeUpdated, withActualTitle(e))
  eventToBeUpdated.masterTimeZone = e.time_zone
  eventToBeUpdated.startBeforeDrag = e.start
  confirmed = false
  updateScope.value = 'series'
  if (e.recurrence_id) showRecurringEventModal.value = true
  else handleUpdateEvent()
}

const handleUpdateRecurringEvent = (scope: RecurringScope) => {
  updateScope.value = scope
  showRecurringEventModal.value = false
  handleUpdateEvent()
}

const handleUpdateEvent = () => {
  if (hasParticipantsOtherThanUser.value && !eventToBeUpdated.isDraft) showNotifyModal.value = true
  else submitEvent(false)
}

const hasParticipantsOtherThanUser = computed(() =>
  invitesOthers(eventToBeUpdated.participants, participantIdentities.data),
)

const submitEvent = (sendEmail: boolean) => {
  confirmed = true
  showNotifyModal.value = false
  const { fromDateTime = '', toDateTime = '' } = eventToBeUpdated
  eventToBeUpdated.start = dayjs(fromDateTime).format('YYYY-MM-DDTHH:mm:ss')
  if (!eventToBeUpdated.isAllDay) {
    eventToBeUpdated.time_zone = userTimeZone()
    eventToBeUpdated.duration = draggedDuration(fromDateTime, toDateTime)
  }

  if (updateScope.value === 'instance') return editEventInstanceSubmit({ sendEmail })

  if (updateScope.value === 'series' && eventToBeUpdated.master_start) {
    eventToBeUpdated.start = shiftedMasterStart(
      eventToBeUpdated.master_start,
      shownStart(eventToBeUpdated.startBeforeDrag),
      dayjs(fromDateTime),
    )
    eventToBeUpdated.time_zone = eventToBeUpdated.masterTimeZone || eventToBeUpdated.time_zone
  }

  const anchorWas =
    updateScope.value === 'following'
      ? shownStart(eventToBeUpdated.startBeforeDrag)
      : dayjs(eventToBeUpdated.master_start)
  const rule = eventToBeUpdated.recurrence_rule
  if (
    anchorWas?.isValid() &&
    rule &&
    typeof rule === 'object' &&
    !anchorWas.isSame(dayjs(eventToBeUpdated.start), 'day')
  )
    eventToBeUpdated.recurrence_rule = reanchoredRule(
      rule,
      anchorWas,
      dayjs(eventToBeUpdated.start),
    )

  if (updateScope.value === 'following') return splitSeriesSubmit({ sendEmail })

  return editEventSubmit({ sendEmail })
}

const shownStart = (start = '') =>
  eventToBeUpdated.isAllDay ? dayjs(start) : fromEventZone(start, eventToBeUpdated.masterTimeZone)

const instanceStart = () => {
  const eventZone = eventToBeUpdated.masterTimeZone || eventToBeUpdated.time_zone
  if (eventToBeUpdated.isAllDay || !eventZone) return eventToBeUpdated.start
  return dayjs
    .tz(eventToBeUpdated.fromDateTime, userTimeZone())
    .tz(eventZone)
    .format('YYYY-MM-DD[T]HH:mm:ss')
}

const onEventSaved = {
  onSuccess: () => raiseToast(__('Event updated'), 'success'),
  onError: (error: Error) => {
    revertUpdate()
    raiseToast(refusalText(error, __('Could not update the event')), 'error')
  },
}

const editEventInstance = useMutation(api.calendar.events.updateInstance, { silent: true })
const draggedOccurrence = () => {
  const { account, master_id, recurrence_id } = eventToBeUpdated
  if (!account || !master_id || !recurrence_id)
    throw new Error('An occurrence update requires an account, series and recurrence ID')
  return { account, master_id, recurrence_id }
}
const draggedSeries = () => {
  const { account } = eventToBeUpdated
  const id = serverEventId(eventToBeUpdated)
  if (!account || !id) throw new Error('An event update requires an account and event ID')
  return { account, id }
}
const editEventInstanceInput = ({ sendEmail }: { sendEmail: boolean }) => ({
  ...draggedOccurrence(),
  patch: {
    start: instanceStart(),
    duration: eventToBeUpdated.duration,
  },
  send_scheduling_messages: sendEmail,
})
async function editEventInstanceSubmit(input: { sendEmail: boolean }) {
  try {
    const result = await editEventInstance.run(editEventInstanceInput(input))
    onEventSaved.onSuccess()
    return result
  } catch (error) {
    onEventSaved.onError(error instanceof Error ? error : new Error(String(error)))
    throw error
  }
}

const splitSeries = useMutation(api.calendar.events.splitSeries, { silent: true })
const splitSeriesInput = ({ sendEmail }: { sendEmail: boolean }) => ({
  ...gridEventFields(eventToBeUpdated),
  ...draggedOccurrence(),
  send_scheduling_messages: sendEmail,
})
async function splitSeriesSubmit(input: { sendEmail: boolean }) {
  try {
    const result = await splitSeries.run(splitSeriesInput(input))
    onEventSaved.onSuccess()
    return result
  } catch (error) {
    onEventSaved.onError(error instanceof Error ? error : new Error(String(error)))
    throw error
  }
}

const editEvent = useMutation(api.calendar.events.update, { silent: true })
const editEventInput = ({ sendEmail }: { sendEmail: boolean }) => ({
  ...gridEventFields(eventToBeUpdated),
  ...draggedSeries(),
  uid: eventToBeUpdated.uid,
  send_scheduling_messages: sendEmail,
})
async function editEventSubmit(input: { sendEmail: boolean }) {
  try {
    const result = await editEvent.run(editEventInput(input))
    onEventSaved.onSuccess()
    return result
  } catch (error) {
    onEventSaved.onError(error instanceof Error ? error : new Error(String(error)))
    throw error
  }
}

const recurringScopeModalProps = computed(() => ({
  title: __('Update repeating event'),
  options: scopeOptions({ isFirst: isFirstOccurrence(eventToBeUpdated) }),
  confirmLabel: __('Update'),
  loading: editEvent.isPending || editEventInstance.isPending || splitSeries.isPending,
}))

const NOTIFY_MODAL_OPTIONS = notifyUpdateModal()
</script>

<template>
  <div class="flex h-full min-h-0 w-full min-w-0 flex-col">
    <LoadFailed
      v-if="events.status === 'error' || todayEvents.status === 'error'"
      variant="section"
      class="shrink-0 p-4"
      :title="__('Could not load calendar events')"
      :retry="retryEvents"
    />
    <AppSidebar
      :is-mobile="isMobile"
      :calendar-color="calendarColor"
      :month="calendarRef?.currentMonth"
      :year="calendarRef?.currentYear"
      :day="calendarRef?.currentDay ?? undefined"
      :events="visibleTodayEvents"
      :selected-event="openEvent"
      @select-date="(date) => calendarRef?.setCalendarDate(date)"
      @select-event="(event, e) => toggleEventDetail(event, rowOf(e), true)"
    />
    <div v-if="!isMobile" class="flex min-h-0 min-w-0 flex-1">
      <div ref="grid" class="min-h-0 min-w-0 flex-1 p-4">
        <Calendar
          ref="calendar"
          :events="gridEvents"
          :loading="eventsPending"
          :config="{
            isEditMode: true,
            enableShortcuts: false,
            labelsOutsideBox: true,
            hideEmptyAllDay: true,
            eventIcons: timeOffIcons,
            weekStart,
          }"
          :on-click="({ e, calendarEvent }) => toggleEventDetail(calendarEvent, pillOf(e))"
          :on-dbl-click="(event) => handleOpenEvent(event)"
          :on-cell-click="openQuickCreate"
          @update="handleUpdate"
          @range-change="(range) => (visibleRange = range)"
        >
          <template
            #header="{
              currentMonthYear,
              enabledModes,
              activeView,
              decrement,
              increment,
              updateActiveView,
              setCalendarDate,
            }"
          >
            <header class="mb-4 flex h-8 items-center gap-2">
              <Button
                :label="__('Today')"
                :tooltip="__('Go to today (T)')"
                @click="setCalendarDate()"
              />
              <div class="flex shrink-0">
                <Button
                  variant="ghost"
                  icon="lucide-chevron-left"
                  :tooltip="__('Previous (←)')"
                  @click="decrement"
                />
                <Button
                  variant="ghost"
                  icon="lucide-chevron-right"
                  :tooltip="__('Next (→)')"
                  @click="increment"
                />
              </div>
              <h1 class="min-w-0 truncate text-lg-medium text-ink-gray-8 xl:text-2xl-medium">
                {{ headerTitle(currentMonthYear).label }}
                <span v-if="headerTitle(currentMonthYear).year" class="font-normal text-ink-gray-5">
                  {{ headerTitle(currentMonthYear).year }}
                </span>
              </h1>
              <div class="ml-auto flex shrink-0 items-center gap-2">
                <TabButtons
                  v-if="roomyHeader"
                  size="md"
                  :options="viewTabs(enabledModes)"
                  :model-value="activeView"
                  @update:model-value="(view) => pickView(enabledModes, view, updateActiveView)"
                />
                <Dropdown v-else :options="viewMenu(enabledModes, activeView, updateActiveView)">
                  <Button
                    :icon-left="enabledModes.find((mode) => mode.value === activeView)?.iconLeft"
                    icon-right="lucide-chevron-down"
                    :label="__(activeView)"
                  />
                </Dropdown>
                <Button
                  variant="subtle"
                  v-bind="newButton"
                  :tooltip="__('New event (E)')"
                  @click="handleOpenEvent({ date: newEventDate() })"
                />
              </div>
            </header>
          </template>

          <template #event-description="{ calendarEvent, date }">
            {{ eventRowDescription(calendarEvent, calendarDaySpan(calendarEvent, date)) }}
          </template>
        </Calendar>
      </div>
      <EventPopover
        :open="!!cardAnchor"
        :anchor="cardAnchor"
        :anchor-moves="cardInGrid"
        :side="cardSide"
        @close="closeEventDetail"
      >
        <EventDetail
          v-if="openEvent"
          :key="openEvent.id + (openEvent.recurrence_id ?? '')"
          variant="popover"
          :calendar-event="openEvent"
          @close="closeEventDetail"
          @edit="editFromDetail"
          @reload-events="reloadEvents"
          @email-participants="emailParticipants"
        />
      </EventPopover>
      <EventPopover
        :open="!!quickSlot"
        :anchor="quickAnchor"
        :side="quickSide"
        glides
        @outside="keepQuickDraft"
        @close="closeQuick"
      >
        <QuickCreate
          v-if="quickSlot"
          ref="quickCreate"
          :key="quickOpened"
          v-model="quickSlot"
          @saved="quickSaved"
          @more="quickMoreOptions"
          @close="closeQuick"
        />
      </EventPopover>
    </div>

    <MobileSearch
      v-else-if="isSearchRoute"
      :query="searchText"
      :rows="searchRows"
      :searching="!searchSettled"
      :asked="searchAsked"
      :filter="searchFilters.filter"
      :account="store.accountId"
      :calendar-options="store.calendarOptions"
      :open-event="openEvent"
      @update:query="setSearchText"
      @set-filter="(patch) => Object.assign(searchFilters.filter, patch)"
      @select="openSearchResult"
    />
    <MobileCalendar
      v-else
      :view="mobileView"
      :events="visibleEvents"
      :selected="mobileDate"
      :now="now"
      :loading="eventsPending"
      @select-date="(date) => (mobileDate = date)"
      @select-view="(view) => (mobileView = view)"
      @select-event="openEventRow"
      @select-slot="handleOpenEvent"
    />
  </div>
  <EventDetailSheet
    v-if="isMobile"
    :calendar-event="selectedCalendarEvent"
    @close="closeEventDetail"
    @edit="editFromDetail"
    @reload-events="reloadEvents"
    @email-participants="emailParticipants"
  />
  <DatesFirstDialog
    v-if="event.calendarEvent"
    :key="`edit-${editKey}`"
    v-model:open="showEditEvent"
    :start="EDIT_START"
    :event="event.calendarEvent"
    @saved="reloadEvents"
  />
  <TimeOffGround
    :rows="[...visibleEvents.filter(takesTheDay), ...dayOffRows]"
    :day-in-view="visibleRange?.view === 'Day' ? visibleRange.startDate : null"
  />
  <DatesFirstDialog
    v-if="datesFirst"
    :key="datesFirst.key"
    v-model:open="showDatesFirst"
    :start="datesFirst.start"
    @saved="reloadEvents"
  />
  <RecurringScopeModal
    v-model="showRecurringEventModal"
    v-bind="recurringScopeModalProps"
    @confirm="handleUpdateRecurringEvent"
  />
  <AdaptiveDialog
    v-model:open="showNotifyModal"
    v-bind="NOTIFY_MODAL_OPTIONS"
    :actions="notifyActions(submitEvent, isMobile)"
  />
  <FrappeConnectDialog />
</template>
