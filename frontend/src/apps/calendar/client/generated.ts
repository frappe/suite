// Generated from src/apps/calendar/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'calendar',
  '/api/suite/calendar/',
  () => import('./validators'),
)

export type CalendarEvent = {
  name: string
  account: string
  id: string
  uid: string
  title: string
  start: string
  duration: string
  time_zone: string
  status: string
  description: string
  show_without_time: 0 | 1
  recurrence_id: string | null
  recurrence_rule: string | { [key: string]: unknown } | null
  organizer: string
  calendars: Array<EventCalendar>
  created: string | null
  draft: 0 | 1
  recurrence_id_time_zone: string
  privacy: string
  free_busy_status: string
  locations: Array<{ [key: string]: unknown }>
  alerts: Array<{ [key: string]: unknown }>
  use_default_alerts: 0 | 1
  created_utc: string
  updated_utc: string
  origin: boolean
  may_invite_self: 0 | 1
  may_invite_others: 0 | 1
  hide_attendees: 0 | 1
  creation: string
  modified: string
  sequence: number
  master_id?: string
  master_start?: string
  master_duration?: string
  links: Array<EventLink>
  participants: Array<Participant>
  conferencing?: Conferencing | null
  keywords: Array<string>
}

export type Conferencing = { meeting_id: string; url: string }

export type EventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type EventLink = { uid: string; href: string | null; content_type: string | null }

export type Participant = {
  uid: string
  roles: { [key: string]: boolean }
  kind: string
  _name: string | null
  email: string
  schedule_id: string | null
  send_to: { [key: string]: string } | null
  participation_status: string
  expect_reply: 0 | 1
  description: string | null
  comment: string | null
  schedule_agent: string
  member_of: { [key: string]: boolean }
  user_image?: string | null
}

export type AccountUpcoming = { name: string; upcoming: number; personal: boolean }

export type BookingHost = { full_name: string; user_image: string | null }

export type BookingQuestion = {
  id: string
  label: string
  kind: 'Short text' | 'Long text' | 'Phone'
  required: boolean
}

export type HostedBookingPage = {
  name: string
  title: string
  slug: string
  enabled: boolean
  description: string | null
  length: number
  slot_interval: 'Length' | '15' | '30'
  buffer: number
  minimum_notice: number
  days_ahead: number
  time_zone: string
  weekly_hours: Array<WeeklyHours>
  questions: Array<BookingQuestion>
  meet: 'New room' | 'One room' | 'No room'
  meet_room: string | null
  verify_email: boolean
  calendar: string
}

export type WeeklyHours = {
  weekday: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday'
  start_time: string
  end_time: string
}

export type PageQuestion = {
  id?: string | null
  label: string
  kind: 'Short text' | 'Long text' | 'Phone'
  required: boolean
}

export type BookingAnswer = { question: string; answer: string }

export type HostedBooking = {
  name: string
  booker_name: string
  booker_email: string
  start: string
  end: string
  cancelled: boolean
  cancel_reason: string | null
  answers: Array<BookingAnswer>
  account: string | null
  event_id: string | null
}

export type EventBooking = { page: string; page_title: string; booking: HostedBooking }

export type FrappeEvent = {
  name: string
  account: string
  id: string
  uid: string
  title: string
  start: string
  duration: string
  time_zone: string
  status: string
  description: string
  show_without_time: 0 | 1
  recurrence_id: string | null
  recurrence_rule: string | { [key: string]: unknown } | null
  organizer: string
  calendars: Array<EventCalendar>
  created: string | null
  draft: 0 | 1
  recurrence_id_time_zone: string
  privacy: string
  free_busy_status: string
  locations: Array<{ [key: string]: unknown }>
  alerts: Array<{ [key: string]: unknown }>
  use_default_alerts: 0 | 1
  created_utc: string
  updated_utc: string
  origin: boolean
  may_invite_self: 0 | 1
  may_invite_others: 0 | 1
  hide_attendees: 0 | 1
  creation: string
  modified: string
  sequence: number
  master_id?: string
  master_start?: string
  master_duration?: string
  links: Array<EventLink>
  participants: Array<Participant>
  conferencing?: Conferencing | null
  keywords: Array<string>
  may_act: LeaveActions
  approver: string
}

export type LeaveActions = { approve: boolean; cancel: boolean; delete: boolean }

export type LeaveApprover = { email: string; full_name: string }

export type LeaveType = { name: string; balance: number | null; counts_holidays: boolean | null }

export type PersonAvailability = { email: string; busy: boolean; away: boolean }

export type CalendarRow = {
  name: string
  account: string
  id: string
  _name: string
  color: string | null
  default: 0 | 1
  visible: 0 | 1
  may_write_all: 0 | 1
  may_delete: 0 | 1
  include_in_availability: 'All' | 'Attending' | 'None'
}

export type InviteDetails = {
  uid: string
  method: string
  exists: boolean
  event: CalendarEvent
  participant: ViewerParticipant | null
}

export type ViewerParticipant = { uid: string; email: string; status: string }

export type EventsGetInput = { from: string; to: string; account?: string }

export type EventsGetOutput = Array<CalendarEvent>

export type UpcomingSummaryInput = { from: string; to: string }

export type UpcomingSummaryOutput = { upcoming: number; accounts: Array<AccountUpcoming> }

export type BookingPageGetInput = { slug: string }

export type BookingPageGetOutput = {
  slug: string
  title: string
  description: string | null
  length_minutes: number
  hosts: Array<BookingHost>
  questions: Array<BookingQuestion>
  verify_email: boolean
}

export type BookingPageSlotsInput = { from: string; to: string; slug: string }

export type BookingPageSlotsOutput = { slots: Array<string>; bookable_until: string }

export type BookingPageCodeInput = { email: string; slug: string }

export type BookingPageCodeOutput = { sent: boolean }

export type BookingPageBookInput = {
  start: string
  time_zone: string
  name: string
  email: string
  answers?: { [key: string]: string }
  code?: string | null
  slot_hint?: string | null
  slug: string
}

export type BookingPageBookOutput = { start: string; end: string; time_zone: string }

export type BookingGetInput = { token: string }

export type BookingGetOutput = {
  title: string
  slug: string | null
  host: BookingHost
  host_email: string | null
  start: string
  end: string
  time_zone: string
  length_minutes: number
  cancelled: boolean
  can_move: boolean
  can_cancel: boolean
  closed: ('too_late' | 'page_off' | 'host_unavailable') | null
  meet_url: string | null
}

export type BookingSlotsInput = { from: string; to: string; token: string }

export type BookingSlotsOutput = { slots: Array<string>; bookable_until: string }

export type BookingMoveInput = { start: string; token: string }

export type BookingMoveOutput = {
  title: string
  slug: string | null
  host: BookingHost
  host_email: string | null
  start: string
  end: string
  time_zone: string
  length_minutes: number
  cancelled: boolean
  can_move: boolean
  can_cancel: boolean
  closed: ('too_late' | 'page_off' | 'host_unavailable') | null
  meet_url: string | null
}

export type BookingCancelInput = { reason?: string | null; token: string }

export type BookingCancelOutput = {
  title: string
  slug: string | null
  host: BookingHost
  host_email: string | null
  start: string
  end: string
  time_zone: string
  length_minutes: number
  cancelled: boolean
  can_move: boolean
  can_cancel: boolean
  closed: ('too_late' | 'page_off' | 'host_unavailable') | null
  meet_url: string | null
}

export type BookingPagesListInput = Record<string, never>

export type BookingPagesListOutput = Array<HostedBookingPage>

export type BookingPageCreateInput = {
  title: string
  slug?: string
  enabled?: boolean
  description?: string | null
  length?: number
  slot_interval?: 'Length' | '15' | '30'
  buffer?: number
  minimum_notice?: number
  days_ahead?: number
  time_zone?: string
  weekly_hours?: Array<WeeklyHours>
  questions?: Array<PageQuestion>
  meet?: 'New room' | 'One room' | 'No room'
  meet_room?: string | null
  verify_email?: boolean
  calendar?: string
}

export type BookingPageCreateOutput = {
  name: string
  title: string
  slug: string
  enabled: boolean
  description: string | null
  length: number
  slot_interval: 'Length' | '15' | '30'
  buffer: number
  minimum_notice: number
  days_ahead: number
  time_zone: string
  weekly_hours: Array<WeeklyHours>
  questions: Array<BookingQuestion>
  meet: 'New room' | 'One room' | 'No room'
  meet_room: string | null
  verify_email: boolean
  calendar: string
}

export type BookingPagePatchInput = {
  title?: string
  slug?: string
  enabled?: boolean
  description?: string | null
  length?: number
  slot_interval?: 'Length' | '15' | '30'
  buffer?: number
  minimum_notice?: number
  days_ahead?: number
  time_zone?: string
  weekly_hours?: Array<WeeklyHours>
  questions?: Array<PageQuestion>
  meet?: 'New room' | 'One room' | 'No room'
  meet_room?: string | null
  verify_email?: boolean
  calendar?: string
  page: string
}

export type BookingPagePatchOutput = {
  name: string
  title: string
  slug: string
  enabled: boolean
  description: string | null
  length: number
  slot_interval: 'Length' | '15' | '30'
  buffer: number
  minimum_notice: number
  days_ahead: number
  time_zone: string
  weekly_hours: Array<WeeklyHours>
  questions: Array<BookingQuestion>
  meet: 'New room' | 'One room' | 'No room'
  meet_room: string | null
  verify_email: boolean
  calendar: string
}

export type BookingPageBookingsInput = { page: string }

export type BookingPageBookingsOutput = Array<HostedBooking>

export type BookedEventGetInput = { event: string }

export type BookedEventGetOutput = Array<EventBooking>

export type BookingPageBookingCancelInput = {
  reason?: string | null
  page: string
  booking: string
}

export type BookingPageBookingCancelOutput = {
  name: string
  booker_name: string
  booker_email: string
  start: string
  end: string
  cancelled: boolean
  cancel_reason: string | null
  answers: Array<BookingAnswer>
  account: string | null
  event_id: string | null
}

export type BookingPageDeleteInput = { page: string }

export type BookingPageDeleteOutput = { count: number }

export type FrappeAccountEventsInput = { from: string; to: string }

export type FrappeAccountEventsOutput = Array<FrappeEvent>

export type FrappeAccountLeaveFormInput = { on: string }

export type FrappeAccountLeaveFormOutput = {
  leave_types: Array<LeaveType>
  approver: LeaveApprover | null
  approvers: Array<LeaveApprover>
  reason_required: boolean
}

export type FrappeAccountLeaveDaysInput = {
  leave_type: string
  from: string
  to: string
  half_day_date?: string
}

export type FrappeAccountLeaveDaysOutput = { days: number }

export type FrappeAccountLeaveDaysOffInput = { year: string }

export type FrappeAccountLeaveDaysOffOutput = { days_off: Array<string> | null }

export type FrappeAccountLeaveApplyInput = {
  leave_type: string
  from_date: string
  to_date: string
  half_day_date: string | null
  reason: string
  approver?: string | null
}

export type FrappeAccountLeaveApplyOutput = { name: string; status: string; url: string }

export type FrappeAccountLeaveActInput = { name: string; action: 'approve' | 'cancel' | 'delete' }

export type FrappeAccountLeaveActOutput = { name: string; action: 'approve' | 'cancel' | 'delete' }

export type CalendarGetCalendarEventsInput = {
  account: string
  from_date: string
  to_date: string
  time_zone: string
}

export type CalendarGetCalendarEventsOutput = Array<CalendarEvent>

export type GetParticipantAvailabilityInput = {
  account: string
  emails: Array<string>
  utc_start: string
  utc_end: string
  uid?: string
}

export type GetParticipantAvailabilityOutput = Array<PersonAvailability>

export type GetCalendarsWithSharedInput = { account: string }

export type GetCalendarsWithSharedOutput = Array<CalendarRow>

export type GetCalendarEventsWithSharedInput = {
  account: string
  from_date: string
  to_date: string
  time_zone: string
}

export type GetCalendarEventsWithSharedOutput = Array<CalendarEvent>

export type SearchCalendarEventsWithSharedInput = {
  account: string
  text?: string | null
  limit?: number
  time_zone?: string | null
  filters?: { [key: string]: unknown } | null
}

export type SearchCalendarEventsWithSharedOutput = Array<CalendarEvent>

export type CreateCalendarInput = { account: string; name: string; color?: string | null }

export type CreateCalendarOutput = string

export type EditCalendarInput = {
  account: string
  id: string
  name?: string | null
  color?: string | null
  default?: boolean
  visible?: boolean | null
}

export type EditCalendarOutput = null

export type DeleteCalendarInput = { account: string; id: string }

export type DeleteCalendarOutput = null

export type AddCalendarEventInput = {
  organizer?: string | null
  calendar_ids?: Array<string> | null
  status?: string
  draft?: boolean
  title?: string | null
  start?: string | null
  duration?: string | null
  time_zone?: string | null
  recurrence_rule?: { [key: string]: unknown } | null
  show_without_time?: boolean
  privacy?: string | null
  free_busy_status?: string | null
  description?: string | null
  locations?: Array<{ [key: string]: unknown }> | null
  links?: Array<{ [key: string]: unknown }> | null
  participants?: Array<{ [key: string]: unknown }> | null
  alerts?: Array<{ [key: string]: unknown }> | null
  use_default_alerts?: boolean
  keywords?: Array<string> | null
  account: string
  send_scheduling_messages?: boolean
}

export type AddCalendarEventOutput = string

export type UpdateCalendarEventInput = {
  organizer?: string | null
  calendar_ids?: Array<string> | null
  status?: string
  draft?: boolean
  title?: string | null
  start?: string | null
  duration?: string | null
  time_zone?: string | null
  recurrence_rule?: { [key: string]: unknown } | null
  show_without_time?: boolean
  privacy?: string | null
  free_busy_status?: string | null
  description?: string | null
  locations?: Array<{ [key: string]: unknown }> | null
  links?: Array<{ [key: string]: unknown }> | null
  participants?: Array<{ [key: string]: unknown }> | null
  alerts?: Array<{ [key: string]: unknown }> | null
  use_default_alerts?: boolean
  keywords?: Array<string> | null
  account: string
  send_scheduling_messages?: boolean
  id: string
  uid?: string | null
}

export type UpdateCalendarEventOutput = null

export type EditCalendarEventInput = {
  organizer?: string | null
  calendar_ids?: Array<string> | null
  status?: string
  draft?: boolean
  title?: string | null
  start?: string | null
  duration?: string | null
  time_zone?: string | null
  recurrence_rule?: { [key: string]: unknown } | null
  show_without_time?: boolean
  privacy?: string | null
  free_busy_status?: string | null
  description?: string | null
  locations?: Array<{ [key: string]: unknown }> | null
  links?: Array<{ [key: string]: unknown }> | null
  participants?: Array<{ [key: string]: unknown }> | null
  alerts?: Array<{ [key: string]: unknown }> | null
  use_default_alerts?: boolean
  keywords?: Array<string> | null
  account: string
  send_scheduling_messages?: boolean
  id: string
}

export type EditCalendarEventOutput = null

export type UpdateCalendarEventInstanceInput = {
  account: string
  master_id: string
  recurrence_id: string
  patch: { [key: string]: unknown }
  send_scheduling_messages?: boolean
}

export type UpdateCalendarEventInstanceOutput = null

export type DeleteCalendarEventsInput = {
  account: string
  ids: Array<string>
  send_scheduling_messages?: boolean
}

export type DeleteCalendarEventsOutput = null

export type DeleteCalendarEventInstanceInput = {
  account: string
  master_id: string
  recurrence_id: string
  send_scheduling_messages?: boolean
}

export type DeleteCalendarEventInstanceOutput = null

export type SplitCalendarEventSeriesInput = {
  organizer?: string | null
  calendar_ids?: Array<string> | null
  status?: string
  draft?: boolean
  title?: string | null
  start?: string | null
  duration?: string | null
  time_zone?: string | null
  recurrence_rule?: { [key: string]: unknown } | null
  show_without_time?: boolean
  privacy?: string | null
  free_busy_status?: string | null
  description?: string | null
  locations?: Array<{ [key: string]: unknown }> | null
  links?: Array<{ [key: string]: unknown }> | null
  participants?: Array<{ [key: string]: unknown }> | null
  alerts?: Array<{ [key: string]: unknown }> | null
  use_default_alerts?: boolean
  keywords?: Array<string> | null
  account: string
  send_scheduling_messages?: boolean
  master_id: string
  recurrence_id: string
}

export type SplitCalendarEventSeriesOutput = string

export type DeleteCalendarEventSeriesFromInput = {
  account: string
  master_id: string
  recurrence_id: string
  send_scheduling_messages?: boolean
}

export type DeleteCalendarEventSeriesFromOutput = null

export type RsvpCalendarEventInput = {
  account: string
  id: string
  response: string
  recurrence_id?: string | null
}

export type RsvpCalendarEventOutput = null

export type GetInviteDetailsInput = { account: string; blob_id: string }

export type GetInviteDetailsOutput = InviteDetails | null

export type AddInviteToCalendarInput = { account: string; blob_id: string }

export type AddInviteToCalendarOutput = {
  name: string
  account: string
  id: string
  uid: string
  title: string
  start: string
  duration: string
  time_zone: string
  status: string
  description: string
  show_without_time: 0 | 1
  recurrence_id: string | null
  recurrence_rule: string | { [key: string]: unknown } | null
  organizer: string
  calendars: Array<EventCalendar>
  created: string | null
  draft: 0 | 1
  recurrence_id_time_zone: string
  privacy: string
  free_busy_status: string
  locations: Array<{ [key: string]: unknown }>
  alerts: Array<{ [key: string]: unknown }>
  use_default_alerts: 0 | 1
  created_utc: string
  updated_utc: string
  origin: boolean
  may_invite_self: 0 | 1
  may_invite_others: 0 | 1
  hide_attendees: 0 | 1
  creation: string
  modified: string
  sequence: number
  master_id?: string
  master_start?: string
  master_duration?: string
  links: Array<EventLink>
  participants: Array<Participant>
  conferencing?: Conferencing | null
  keywords: Array<string>
}

export type RsvpToInviteInput = {
  account: string
  blob_id: string
  response: 'accepted' | 'tentative' | 'declined'
}

export type RsvpToInviteOutput = {
  name: string
  account: string
  id: string
  uid: string
  title: string
  start: string
  duration: string
  time_zone: string
  status: string
  description: string
  show_without_time: 0 | 1
  recurrence_id: string | null
  recurrence_rule: string | { [key: string]: unknown } | null
  organizer: string
  calendars: Array<EventCalendar>
  created: string | null
  draft: 0 | 1
  recurrence_id_time_zone: string
  privacy: string
  free_busy_status: string
  locations: Array<{ [key: string]: unknown }>
  alerts: Array<{ [key: string]: unknown }>
  use_default_alerts: 0 | 1
  created_utc: string
  updated_utc: string
  origin: boolean
  may_invite_self: 0 | 1
  may_invite_others: 0 | 1
  hide_attendees: 0 | 1
  creation: string
  modified: string
  sequence: number
  master_id?: string
  master_start?: string
  master_duration?: string
  links: Array<EventLink>
  participants: Array<Participant>
  conferencing?: Conferencing | null
  keywords: Array<string>
}

export const api = {
  events: {
    list: query<EventsGetInput, EventsGetOutput, 'BadRequest' | 'PermissionError'>(
      'events_get',
      'events.list',
      'GET',
      'events',
    ),
    upcoming: query<UpcomingSummaryInput, UpcomingSummaryOutput, 'BadRequest'>(
      'upcoming_summary',
      'events.upcoming',
      'GET',
      'upcoming-summary',
    ),
    window: query<CalendarGetCalendarEventsInput, CalendarGetCalendarEventsOutput>(
      'calendar.get_calendar_events',
      'events.window',
      'POST',
      '/api/method/suite.calendar.api.get_calendar_events',
      { envelope: 'message' },
    ),
    sharedWindow: query<
      GetCalendarEventsWithSharedInput,
      GetCalendarEventsWithSharedOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_calendar_events_with_shared',
      'events.sharedWindow',
      'POST',
      '/api/method/suite.calendar.api.get_calendar_events_with_shared',
      { envelope: 'message' },
    ),
    search: query<
      SearchCalendarEventsWithSharedInput,
      SearchCalendarEventsWithSharedOutput,
      'PermissionError' | 'ValidationError'
    >(
      'search_calendar_events_with_shared',
      'events.search',
      'POST',
      '/api/method/suite.calendar.api.search_calendar_events_with_shared',
      { envelope: 'message' },
    ),
    create: mutation<
      AddCalendarEventInput,
      AddCalendarEventOutput,
      'PermissionError' | 'ValidationError'
    >(
      'add_calendar_event',
      'events.create',
      'POST',
      '/api/method/suite.calendar.doctype.calendar_event.calendar_event.add_calendar_event',
      { envelope: 'message' },
    ),
    update: mutation<
      UpdateCalendarEventInput,
      UpdateCalendarEventOutput,
      'PermissionError' | 'ValidationError'
    >(
      'update_calendar_event',
      'events.update',
      'POST',
      '/api/method/suite.calendar.doctype.calendar_event.calendar_event.update_calendar_event',
      { envelope: 'message', empty: true },
    ),
    edit: mutation<
      EditCalendarEventInput,
      EditCalendarEventOutput,
      'PermissionError' | 'ValidationError'
    >(
      'edit_calendar_event',
      'events.edit',
      'POST',
      '/api/method/suite.calendar.api.edit_calendar_event',
      { envelope: 'message', empty: true },
    ),
    updateInstance: mutation<
      UpdateCalendarEventInstanceInput,
      UpdateCalendarEventInstanceOutput,
      'PermissionError' | 'ValidationError'
    >(
      'update_calendar_event_instance',
      'events.updateInstance',
      'POST',
      '/api/method/suite.calendar.doctype.calendar_event.calendar_event.update_calendar_event_instance',
      { envelope: 'message', empty: true },
    ),
    delete: mutation<
      DeleteCalendarEventsInput,
      DeleteCalendarEventsOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_calendar_events',
      'events.delete',
      'POST',
      '/api/method/suite.calendar.doctype.calendar_event.calendar_event.delete_calendar_events',
      { envelope: 'message', empty: true },
    ),
    deleteInstance: mutation<
      DeleteCalendarEventInstanceInput,
      DeleteCalendarEventInstanceOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_calendar_event_instance',
      'events.deleteInstance',
      'POST',
      '/api/method/suite.calendar.doctype.calendar_event.calendar_event.delete_calendar_event_instance',
      { envelope: 'message', empty: true },
    ),
    splitSeries: mutation<
      SplitCalendarEventSeriesInput,
      SplitCalendarEventSeriesOutput,
      'PermissionError' | 'ValidationError'
    >(
      'split_calendar_event_series',
      'events.splitSeries',
      'POST',
      '/api/method/suite.calendar.api.split_calendar_event_series',
      { envelope: 'message' },
    ),
    deleteFollowing: mutation<
      DeleteCalendarEventSeriesFromInput,
      DeleteCalendarEventSeriesFromOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_calendar_event_series_from',
      'events.deleteFollowing',
      'POST',
      '/api/method/suite.calendar.api.delete_calendar_event_series_from',
      { envelope: 'message', empty: true },
    ),
    respond: mutation<
      RsvpCalendarEventInput,
      RsvpCalendarEventOutput,
      'PermissionError' | 'ValidationError'
    >(
      'rsvp_calendar_event',
      'events.respond',
      'POST',
      '/api/method/suite.calendar.api.rsvp_calendar_event',
      { envelope: 'message', empty: true },
    ),
  },
  bookingPages: {
    get: query<
      BookingPageGetInput,
      BookingPageGetOutput,
      'DoesNotExistError' | 'RateLimitExceededError'
    >('booking_page_get', 'bookingPages.get', 'GET', 'booking-pages/{slug}'),
    slots: query<
      BookingPageSlotsInput,
      BookingPageSlotsOutput,
      'BadRequest' | 'DoesNotExistError' | 'RateLimitExceededError'
    >('booking_page_slots', 'bookingPages.slots', 'GET', 'booking-pages/{slug}/slots'),
    sendCode: mutation<
      BookingPageCodeInput,
      BookingPageCodeOutput,
      'BadRequest' | 'DoesNotExistError' | 'RateLimitExceededError'
    >('booking_page_code', 'bookingPages.sendCode', 'POST', 'booking-pages/{slug}/codes'),
    book: mutation<
      BookingPageBookInput,
      BookingPageBookOutput,
      | 'BadRequest'
      | 'DoesNotExistError'
      | 'RateLimitExceededError'
      | 'BookingRefused'
      | 'BookingSlotTaken'
      | 'BookingCodeRefused'
    >('booking_page_book', 'bookingPages.book', 'POST', 'booking-pages/{slug}/bookings'),
    list: query<BookingPagesListInput, BookingPagesListOutput>(
      'booking_pages_list',
      'bookingPages.list',
      'GET',
      'booking-pages',
    ),
    create: mutation<
      BookingPageCreateInput,
      BookingPageCreateOutput,
      'BadRequest' | 'BookingSlugRefused' | 'BookingHoursRefused'
    >('booking_page_create', 'bookingPages.create', 'POST', 'booking-pages'),
    update: mutation<
      BookingPagePatchInput,
      BookingPagePatchOutput,
      'BadRequest' | 'BookingSlugRefused' | 'BookingHoursRefused' | 'DoesNotExistError'
    >('booking_page_patch', 'bookingPages.update', 'PATCH', 'booking-pages/{page}'),
    bookings: query<BookingPageBookingsInput, BookingPageBookingsOutput, 'DoesNotExistError'>(
      'booking_page_bookings',
      'bookingPages.bookings',
      'GET',
      'booking-pages/{page}/bookings',
    ),
    forEvent: query<BookedEventGetInput, BookedEventGetOutput, 'BadRequest'>(
      'booked_event_get',
      'bookingPages.forEvent',
      'GET',
      'booked-events/{event}',
    ),
    cancelBooking: mutation<
      BookingPageBookingCancelInput,
      BookingPageBookingCancelOutput,
      'BadRequest' | 'DoesNotExistError' | 'BookingClosed'
    >(
      'booking_page_booking_cancel',
      'bookingPages.cancelBooking',
      'POST',
      'booking-pages/{page}/bookings/{booking}/cancel',
    ),
    delete: mutation<BookingPageDeleteInput, BookingPageDeleteOutput, 'DoesNotExistError'>(
      'booking_page_delete',
      'bookingPages.delete',
      'DELETE',
      'booking-pages/{page}',
    ),
  },
  bookings: {
    get: query<BookingGetInput, BookingGetOutput, 'DoesNotExistError' | 'RateLimitExceededError'>(
      'booking_get',
      'bookings.get',
      'GET',
      'bookings/{token}',
    ),
    slots: query<
      BookingSlotsInput,
      BookingSlotsOutput,
      'BadRequest' | 'DoesNotExistError' | 'RateLimitExceededError' | 'BookingClosed'
    >('booking_slots', 'bookings.slots', 'GET', 'bookings/{token}/slots'),
    move: mutation<
      BookingMoveInput,
      BookingMoveOutput,
      | 'BadRequest'
      | 'DoesNotExistError'
      | 'RateLimitExceededError'
      | 'BookingClosed'
      | 'BookingSlotTaken'
    >('booking_move', 'bookings.move', 'POST', 'bookings/{token}/move'),
    cancel: mutation<
      BookingCancelInput,
      BookingCancelOutput,
      'BadRequest' | 'DoesNotExistError' | 'RateLimitExceededError' | 'BookingClosed'
    >('booking_cancel', 'bookings.cancel', 'POST', 'bookings/{token}/cancel'),
  },
  frappeAccount: {
    events: query<FrappeAccountEventsInput, FrappeAccountEventsOutput, 'BadRequest'>(
      'frappe_account_events',
      'frappeAccount.events',
      'GET',
      'frappe-account/events',
    ),
    leaveForm: query<FrappeAccountLeaveFormInput, FrappeAccountLeaveFormOutput, 'BadRequest'>(
      'frappe_account_leave_form',
      'frappeAccount.leaveForm',
      'GET',
      'frappe-account/leave',
    ),
    leaveDays: query<FrappeAccountLeaveDaysInput, FrappeAccountLeaveDaysOutput, 'BadRequest'>(
      'frappe_account_leave_days',
      'frappeAccount.leaveDays',
      'GET',
      'frappe-account/leave/days',
    ),
    leaveDaysOff: query<
      FrappeAccountLeaveDaysOffInput,
      FrappeAccountLeaveDaysOffOutput,
      'BadRequest'
    >(
      'frappe_account_leave_days_off',
      'frappeAccount.leaveDaysOff',
      'GET',
      'frappe-account/leave/days-off',
    ),
    applyLeave: mutation<FrappeAccountLeaveApplyInput, FrappeAccountLeaveApplyOutput, 'BadRequest'>(
      'frappe_account_leave_apply',
      'frappeAccount.applyLeave',
      'POST',
      'frappe-account/leave',
    ),
    actOnLeave: mutation<FrappeAccountLeaveActInput, FrappeAccountLeaveActOutput, 'BadRequest'>(
      'frappe_account_leave_act',
      'frappeAccount.actOnLeave',
      'POST',
      'frappe-account/leave/act',
    ),
  },
  availability: {
    participants: query<
      GetParticipantAvailabilityInput,
      GetParticipantAvailabilityOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_participant_availability',
      'availability.participants',
      'POST',
      '/api/method/suite.calendar.api.get_participant_availability',
      { envelope: 'message' },
    ),
  },
  calendars: {
    list: query<
      GetCalendarsWithSharedInput,
      GetCalendarsWithSharedOutput,
      'PermissionError' | 'ValidationError'
    >(
      'get_calendars_with_shared',
      'calendars.list',
      'POST',
      '/api/method/suite.calendar.api.get_calendars_with_shared',
      { envelope: 'message' },
    ),
    create: mutation<
      CreateCalendarInput,
      CreateCalendarOutput,
      'PermissionError' | 'ValidationError'
    >(
      'create_calendar',
      'calendars.create',
      'POST',
      '/api/method/suite.calendar.api.create_calendar',
      { envelope: 'message' },
    ),
    update: mutation<EditCalendarInput, EditCalendarOutput, 'PermissionError' | 'ValidationError'>(
      'edit_calendar',
      'calendars.update',
      'POST',
      '/api/method/suite.calendar.api.edit_calendar',
      { envelope: 'message', empty: true },
    ),
    delete: mutation<
      DeleteCalendarInput,
      DeleteCalendarOutput,
      'PermissionError' | 'ValidationError'
    >(
      'delete_calendar',
      'calendars.delete',
      'POST',
      '/api/method/suite.calendar.api.delete_calendar',
      { envelope: 'message', empty: true },
    ),
  },
  invites: {
    get: query<GetInviteDetailsInput, GetInviteDetailsOutput>(
      'get_invite_details',
      'invites.get',
      'POST',
      '/api/method/suite.calendar.api.invites.get_invite_details',
      { envelope: 'message' },
    ),
    add: mutation<AddInviteToCalendarInput, AddInviteToCalendarOutput>(
      'add_invite_to_calendar',
      'invites.add',
      'POST',
      '/api/method/suite.calendar.api.invites.add_invite_to_calendar',
      { envelope: 'message' },
    ),
    respond: mutation<RsvpToInviteInput, RsvpToInviteOutput>(
      'rsvp_to_invite',
      'invites.respond',
      'POST',
      '/api/method/suite.calendar.api.invites.rsvp_to_invite',
      { envelope: 'message' },
    ),
  },
} as const
