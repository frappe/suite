// Generated from src/apps/calendar/client/contract.json. Do not edit.
import type { MutationRef, PageRef, QueryRef } from '@/platform/transport'

export type EventsGetOutputCalendarEvent = {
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
  calendars: Array<EventsGetOutputEventCalendar>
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
  links: Array<EventsGetOutputEventLink>
  participants: Array<EventsGetOutputParticipant>
  conferencing?: EventsGetOutputConferencing | null
  keywords: Array<string>
}

export type EventsGetOutputConferencing = { meeting_id: string; url: string }

export type EventsGetOutputEventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type EventsGetOutputEventLink = {
  uid: string
  href: string | null
  content_type: string | null
}

export type EventsGetOutputParticipant = {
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

export type EventsGetInput = { from: string; to: string; account?: string }

export type EventsGetOutput = Array<EventsGetOutputCalendarEvent>

export type EventsGetError = 'BadRequest' | 'PermissionError'

const operationEventsGet: QueryRef<EventsGetInput, EventsGetOutput, EventsGetError> = {
  id: 'events_get',
  owner: 'calendar',
  kind: 'query',
  publicName: 'events.list',
  method: 'GET',
  path: 'events',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationEventsGet,
}

export type UpcomingSummaryOutputAccountUpcoming = {
  name: string
  upcoming: number
  personal: boolean
}

export type UpcomingSummaryInput = { from: string; to: string }

export type UpcomingSummaryOutput = {
  upcoming: number
  accounts: Array<UpcomingSummaryOutputAccountUpcoming>
}

export type UpcomingSummaryError = 'BadRequest'

const operationUpcomingSummary: QueryRef<
  UpcomingSummaryInput,
  UpcomingSummaryOutput,
  UpcomingSummaryError
> = {
  id: 'upcoming_summary',
  owner: 'calendar',
  kind: 'query',
  publicName: 'events.upcoming',
  method: 'GET',
  path: 'upcoming-summary',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationUpcomingSummary,
}

export type BookingPageGetOutputBookingHost = { full_name: string; user_image: string | null }

export type BookingPageGetOutputBookingQuestion = {
  id: string
  label: string
  kind: 'Short text' | 'Long text' | 'Phone'
  required: boolean
}

export type BookingPageGetInput = { slug: string }

export type BookingPageGetOutput = {
  slug: string
  title: string
  description: string | null
  length_minutes: number
  hosts: Array<BookingPageGetOutputBookingHost>
  questions: Array<BookingPageGetOutputBookingQuestion>
  verify_email: boolean
}

export type BookingPageGetError = 'DoesNotExistError' | 'RateLimitExceededError'

const operationBookingPageGet: QueryRef<
  BookingPageGetInput,
  BookingPageGetOutput,
  BookingPageGetError
> = {
  id: 'booking_page_get',
  owner: 'calendar',
  kind: 'query',
  publicName: 'bookingPages.get',
  method: 'GET',
  path: 'booking-pages/{slug}',
  prefix: '/api/suite/calendar/',
  pathParams: ['slug'],
  nodeParams: [],
  entity: null,
  errors: ['DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationBookingPageGet,
}

export type BookingPageSlotsInput = { from: string; to: string; slug: string }

export type BookingPageSlotsOutput = { slots: Array<string>; bookable_until: string }

export type BookingPageSlotsError = 'BadRequest' | 'DoesNotExistError' | 'RateLimitExceededError'

const operationBookingPageSlots: QueryRef<
  BookingPageSlotsInput,
  BookingPageSlotsOutput,
  BookingPageSlotsError
> = {
  id: 'booking_page_slots',
  owner: 'calendar',
  kind: 'query',
  publicName: 'bookingPages.slots',
  method: 'GET',
  path: 'booking-pages/{slug}/slots',
  prefix: '/api/suite/calendar/',
  pathParams: ['slug'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationBookingPageSlots,
}

export type BookingPageCodeInput = { email: string; slug: string }

export type BookingPageCodeOutput = { sent: boolean }

export type BookingPageCodeError = 'BadRequest' | 'DoesNotExistError' | 'RateLimitExceededError'

const operationBookingPageCode: MutationRef<
  BookingPageCodeInput,
  BookingPageCodeOutput,
  BookingPageCodeError
> = {
  id: 'booking_page_code',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'bookingPages.sendCode',
  method: 'POST',
  path: 'booking-pages/{slug}/codes',
  prefix: '/api/suite/calendar/',
  pathParams: ['slug'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationBookingPageCode,
}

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

export type BookingPageBookError =
  | 'BadRequest'
  | 'DoesNotExistError'
  | 'RateLimitExceededError'
  | 'BookingRefused'
  | 'BookingSlotTaken'
  | 'BookingCodeRefused'

const operationBookingPageBook: MutationRef<
  BookingPageBookInput,
  BookingPageBookOutput,
  BookingPageBookError
> = {
  id: 'booking_page_book',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'bookingPages.book',
  method: 'POST',
  path: 'booking-pages/{slug}/bookings',
  prefix: '/api/suite/calendar/',
  pathParams: ['slug'],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'DoesNotExistError',
    'RateLimitExceededError',
    'BookingRefused',
    'BookingSlotTaken',
    'BookingCodeRefused',
  ],
  loadValidators: async () => (await import('./validators')).operationBookingPageBook,
}

export type BookingGetOutputBookingHost = { full_name: string; user_image: string | null }

export type BookingGetInput = { token: string }

export type BookingGetOutput = {
  title: string
  slug: string | null
  host: BookingGetOutputBookingHost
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

export type BookingGetError = 'DoesNotExistError' | 'RateLimitExceededError'

const operationBookingGet: QueryRef<BookingGetInput, BookingGetOutput, BookingGetError> = {
  id: 'booking_get',
  owner: 'calendar',
  kind: 'query',
  publicName: 'bookings.get',
  method: 'GET',
  path: 'bookings/{token}',
  prefix: '/api/suite/calendar/',
  pathParams: ['token'],
  nodeParams: [],
  entity: null,
  errors: ['DoesNotExistError', 'RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationBookingGet,
}

export type BookingSlotsInput = { from: string; to: string; token: string }

export type BookingSlotsOutput = { slots: Array<string>; bookable_until: string }

export type BookingSlotsError =
  'BadRequest' | 'DoesNotExistError' | 'RateLimitExceededError' | 'BookingClosed'

const operationBookingSlots: QueryRef<BookingSlotsInput, BookingSlotsOutput, BookingSlotsError> = {
  id: 'booking_slots',
  owner: 'calendar',
  kind: 'query',
  publicName: 'bookings.slots',
  method: 'GET',
  path: 'bookings/{token}/slots',
  prefix: '/api/suite/calendar/',
  pathParams: ['token'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'DoesNotExistError', 'RateLimitExceededError', 'BookingClosed'],
  loadValidators: async () => (await import('./validators')).operationBookingSlots,
}

export type BookingMoveOutputBookingHost = { full_name: string; user_image: string | null }

export type BookingMoveInput = { start: string; token: string }

export type BookingMoveOutput = {
  title: string
  slug: string | null
  host: BookingMoveOutputBookingHost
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

export type BookingMoveError =
  | 'BadRequest'
  | 'DoesNotExistError'
  | 'RateLimitExceededError'
  | 'BookingClosed'
  | 'BookingSlotTaken'

const operationBookingMove: MutationRef<BookingMoveInput, BookingMoveOutput, BookingMoveError> = {
  id: 'booking_move',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'bookings.move',
  method: 'POST',
  path: 'bookings/{token}/move',
  prefix: '/api/suite/calendar/',
  pathParams: ['token'],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'DoesNotExistError',
    'RateLimitExceededError',
    'BookingClosed',
    'BookingSlotTaken',
  ],
  loadValidators: async () => (await import('./validators')).operationBookingMove,
}

export type BookingCancelOutputBookingHost = { full_name: string; user_image: string | null }

export type BookingCancelInput = { reason?: string | null; token: string }

export type BookingCancelOutput = {
  title: string
  slug: string | null
  host: BookingCancelOutputBookingHost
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

export type BookingCancelError =
  'BadRequest' | 'DoesNotExistError' | 'RateLimitExceededError' | 'BookingClosed'

const operationBookingCancel: MutationRef<
  BookingCancelInput,
  BookingCancelOutput,
  BookingCancelError
> = {
  id: 'booking_cancel',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'bookings.cancel',
  method: 'POST',
  path: 'bookings/{token}/cancel',
  prefix: '/api/suite/calendar/',
  pathParams: ['token'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'DoesNotExistError', 'RateLimitExceededError', 'BookingClosed'],
  loadValidators: async () => (await import('./validators')).operationBookingCancel,
}

export type BookingPagesListOutputBookingQuestion = {
  id: string
  label: string
  kind: 'Short text' | 'Long text' | 'Phone'
  required: boolean
}

export type BookingPagesListOutputHostedBookingPage = {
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
  weekly_hours: Array<BookingPagesListOutputWeeklyHours>
  questions: Array<BookingPagesListOutputBookingQuestion>
  meet: 'New room' | 'One room' | 'No room'
  meet_room: string | null
  verify_email: boolean
  calendar: string
}

export type BookingPagesListOutputWeeklyHours = {
  weekday: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday'
  start_time: string
  end_time: string
}

export type BookingPagesListInput = Record<string, never>

export type BookingPagesListOutput = Array<BookingPagesListOutputHostedBookingPage>

export type BookingPagesListError = never

const operationBookingPagesList: QueryRef<
  BookingPagesListInput,
  BookingPagesListOutput,
  BookingPagesListError
> = {
  id: 'booking_pages_list',
  owner: 'calendar',
  kind: 'query',
  publicName: 'bookingPages.list',
  method: 'GET',
  path: 'booking-pages',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationBookingPagesList,
}

export type BookingPageCreateInputPageQuestion = {
  id?: string | null
  label: string
  kind: 'Short text' | 'Long text' | 'Phone'
  required: boolean
}

export type BookingPageCreateInputWeeklyHours = {
  weekday: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday'
  start_time: string
  end_time: string
}

export type BookingPageCreateOutputBookingQuestion = {
  id: string
  label: string
  kind: 'Short text' | 'Long text' | 'Phone'
  required: boolean
}

export type BookingPageCreateOutputWeeklyHours = {
  weekday: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday'
  start_time: string
  end_time: string
}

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
  weekly_hours?: Array<BookingPageCreateInputWeeklyHours>
  questions?: Array<BookingPageCreateInputPageQuestion>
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
  weekly_hours: Array<BookingPageCreateOutputWeeklyHours>
  questions: Array<BookingPageCreateOutputBookingQuestion>
  meet: 'New room' | 'One room' | 'No room'
  meet_room: string | null
  verify_email: boolean
  calendar: string
}

export type BookingPageCreateError = 'BadRequest' | 'BookingSlugRefused' | 'BookingHoursRefused'

const operationBookingPageCreate: MutationRef<
  BookingPageCreateInput,
  BookingPageCreateOutput,
  BookingPageCreateError
> = {
  id: 'booking_page_create',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'bookingPages.create',
  method: 'POST',
  path: 'booking-pages',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'BookingSlugRefused', 'BookingHoursRefused'],
  loadValidators: async () => (await import('./validators')).operationBookingPageCreate,
}

export type BookingPagePatchInputPageQuestion = {
  id?: string | null
  label: string
  kind: 'Short text' | 'Long text' | 'Phone'
  required: boolean
}

export type BookingPagePatchInputWeeklyHours = {
  weekday: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday'
  start_time: string
  end_time: string
}

export type BookingPagePatchOutputBookingQuestion = {
  id: string
  label: string
  kind: 'Short text' | 'Long text' | 'Phone'
  required: boolean
}

export type BookingPagePatchOutputWeeklyHours = {
  weekday: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday' | 'Sunday'
  start_time: string
  end_time: string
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
  weekly_hours?: Array<BookingPagePatchInputWeeklyHours>
  questions?: Array<BookingPagePatchInputPageQuestion>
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
  weekly_hours: Array<BookingPagePatchOutputWeeklyHours>
  questions: Array<BookingPagePatchOutputBookingQuestion>
  meet: 'New room' | 'One room' | 'No room'
  meet_room: string | null
  verify_email: boolean
  calendar: string
}

export type BookingPagePatchError =
  'BadRequest' | 'BookingSlugRefused' | 'BookingHoursRefused' | 'DoesNotExistError'

const operationBookingPagePatch: MutationRef<
  BookingPagePatchInput,
  BookingPagePatchOutput,
  BookingPagePatchError
> = {
  id: 'booking_page_patch',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'bookingPages.update',
  method: 'PATCH',
  path: 'booking-pages/{page}',
  prefix: '/api/suite/calendar/',
  pathParams: ['page'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'BookingSlugRefused', 'BookingHoursRefused', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).operationBookingPagePatch,
}

export type BookingPageBookingsOutputBookingAnswer = { question: string; answer: string }

export type BookingPageBookingsOutputHostedBooking = {
  name: string
  booker_name: string
  booker_email: string
  start: string
  end: string
  cancelled: boolean
  cancel_reason: string | null
  answers: Array<BookingPageBookingsOutputBookingAnswer>
  account: string | null
  event_id: string | null
}

export type BookingPageBookingsInput = { page: string }

export type BookingPageBookingsOutput = Array<BookingPageBookingsOutputHostedBooking>

export type BookingPageBookingsError = 'DoesNotExistError'

const operationBookingPageBookings: QueryRef<
  BookingPageBookingsInput,
  BookingPageBookingsOutput,
  BookingPageBookingsError
> = {
  id: 'booking_page_bookings',
  owner: 'calendar',
  kind: 'query',
  publicName: 'bookingPages.bookings',
  method: 'GET',
  path: 'booking-pages/{page}/bookings',
  prefix: '/api/suite/calendar/',
  pathParams: ['page'],
  nodeParams: [],
  entity: null,
  errors: ['DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).operationBookingPageBookings,
}

export type BookedEventGetOutputBookingAnswer = { question: string; answer: string }

export type BookedEventGetOutputEventBooking = {
  page: string
  page_title: string
  booking: BookedEventGetOutputHostedBooking
}

export type BookedEventGetOutputHostedBooking = {
  name: string
  booker_name: string
  booker_email: string
  start: string
  end: string
  cancelled: boolean
  cancel_reason: string | null
  answers: Array<BookedEventGetOutputBookingAnswer>
  account: string | null
  event_id: string | null
}

export type BookedEventGetInput = { event: string }

export type BookedEventGetOutput = Array<BookedEventGetOutputEventBooking>

export type BookedEventGetError = 'BadRequest'

const operationBookedEventGet: QueryRef<
  BookedEventGetInput,
  BookedEventGetOutput,
  BookedEventGetError
> = {
  id: 'booked_event_get',
  owner: 'calendar',
  kind: 'query',
  publicName: 'bookingPages.forEvent',
  method: 'GET',
  path: 'booked-events/{event}',
  prefix: '/api/suite/calendar/',
  pathParams: ['event'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationBookedEventGet,
}

export type BookingPageBookingCancelOutputBookingAnswer = { question: string; answer: string }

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
  answers: Array<BookingPageBookingCancelOutputBookingAnswer>
  account: string | null
  event_id: string | null
}

export type BookingPageBookingCancelError = 'BadRequest' | 'DoesNotExistError' | 'BookingClosed'

const operationBookingPageBookingCancel: MutationRef<
  BookingPageBookingCancelInput,
  BookingPageBookingCancelOutput,
  BookingPageBookingCancelError
> = {
  id: 'booking_page_booking_cancel',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'bookingPages.cancelBooking',
  method: 'POST',
  path: 'booking-pages/{page}/bookings/{booking}/cancel',
  prefix: '/api/suite/calendar/',
  pathParams: ['page', 'booking'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'DoesNotExistError', 'BookingClosed'],
  loadValidators: async () => (await import('./validators')).operationBookingPageBookingCancel,
}

export type BookingPageDeleteInput = { page: string }

export type BookingPageDeleteOutput = { count: number }

export type BookingPageDeleteError = 'DoesNotExistError'

const operationBookingPageDelete: MutationRef<
  BookingPageDeleteInput,
  BookingPageDeleteOutput,
  BookingPageDeleteError
> = {
  id: 'booking_page_delete',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'bookingPages.delete',
  method: 'DELETE',
  path: 'booking-pages/{page}',
  prefix: '/api/suite/calendar/',
  pathParams: ['page'],
  nodeParams: [],
  entity: null,
  errors: ['DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).operationBookingPageDelete,
}

export type FrappeAccountEventsOutputConferencing = { meeting_id: string; url: string }

export type FrappeAccountEventsOutputEventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type FrappeAccountEventsOutputEventLink = {
  uid: string
  href: string | null
  content_type: string | null
}

export type FrappeAccountEventsOutputFrappeEvent = {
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
  calendars: Array<FrappeAccountEventsOutputEventCalendar>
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
  links: Array<FrappeAccountEventsOutputEventLink>
  participants: Array<FrappeAccountEventsOutputParticipant>
  conferencing?: FrappeAccountEventsOutputConferencing | null
  keywords: Array<string>
  may_act: FrappeAccountEventsOutputLeaveActions
  approver: string
}

export type FrappeAccountEventsOutputLeaveActions = {
  approve: boolean
  cancel: boolean
  delete: boolean
}

export type FrappeAccountEventsOutputParticipant = {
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

export type FrappeAccountEventsInput = { from: string; to: string }

export type FrappeAccountEventsOutput = Array<FrappeAccountEventsOutputFrappeEvent>

export type FrappeAccountEventsError = 'BadRequest'

const operationFrappeAccountEvents: QueryRef<
  FrappeAccountEventsInput,
  FrappeAccountEventsOutput,
  FrappeAccountEventsError
> = {
  id: 'frappe_account_events',
  owner: 'calendar',
  kind: 'query',
  publicName: 'frappeAccount.events',
  method: 'GET',
  path: 'frappe-account/events',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountEvents,
}

export type FrappeAccountLeaveFormOutputLeaveApprover = { email: string; full_name: string }

export type FrappeAccountLeaveFormOutputLeaveType = {
  name: string
  balance: number | null
  counts_holidays: boolean | null
}

export type FrappeAccountLeaveFormInput = { on: string }

export type FrappeAccountLeaveFormOutput = {
  leave_types: Array<FrappeAccountLeaveFormOutputLeaveType>
  approver: FrappeAccountLeaveFormOutputLeaveApprover | null
  approvers: Array<FrappeAccountLeaveFormOutputLeaveApprover>
  reason_required: boolean
}

export type FrappeAccountLeaveFormError = 'BadRequest'

const operationFrappeAccountLeaveForm: QueryRef<
  FrappeAccountLeaveFormInput,
  FrappeAccountLeaveFormOutput,
  FrappeAccountLeaveFormError
> = {
  id: 'frappe_account_leave_form',
  owner: 'calendar',
  kind: 'query',
  publicName: 'frappeAccount.leaveForm',
  method: 'GET',
  path: 'frappe-account/leave',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountLeaveForm,
}

export type FrappeAccountLeaveDaysInput = {
  leave_type: string
  from: string
  to: string
  half_day_date?: string
}

export type FrappeAccountLeaveDaysOutput = { days: number }

export type FrappeAccountLeaveDaysError = 'BadRequest'

const operationFrappeAccountLeaveDays: QueryRef<
  FrappeAccountLeaveDaysInput,
  FrappeAccountLeaveDaysOutput,
  FrappeAccountLeaveDaysError
> = {
  id: 'frappe_account_leave_days',
  owner: 'calendar',
  kind: 'query',
  publicName: 'frappeAccount.leaveDays',
  method: 'GET',
  path: 'frappe-account/leave/days',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountLeaveDays,
}

export type FrappeAccountLeaveDaysOffInput = { year: string }

export type FrappeAccountLeaveDaysOffOutput = { days_off: Array<string> | null }

export type FrappeAccountLeaveDaysOffError = 'BadRequest'

const operationFrappeAccountLeaveDaysOff: QueryRef<
  FrappeAccountLeaveDaysOffInput,
  FrappeAccountLeaveDaysOffOutput,
  FrappeAccountLeaveDaysOffError
> = {
  id: 'frappe_account_leave_days_off',
  owner: 'calendar',
  kind: 'query',
  publicName: 'frappeAccount.leaveDaysOff',
  method: 'GET',
  path: 'frappe-account/leave/days-off',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountLeaveDaysOff,
}

export type FrappeAccountLeaveApplyInput = {
  leave_type: string
  from_date: string
  to_date: string
  half_day_date: string | null
  reason: string
  approver?: string | null
}

export type FrappeAccountLeaveApplyOutput = { name: string; status: string; url: string }

export type FrappeAccountLeaveApplyError = 'BadRequest'

const operationFrappeAccountLeaveApply: MutationRef<
  FrappeAccountLeaveApplyInput,
  FrappeAccountLeaveApplyOutput,
  FrappeAccountLeaveApplyError
> = {
  id: 'frappe_account_leave_apply',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'frappeAccount.applyLeave',
  method: 'POST',
  path: 'frappe-account/leave',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountLeaveApply,
}

export type FrappeAccountLeaveActInput = { name: string; action: 'approve' | 'cancel' | 'delete' }

export type FrappeAccountLeaveActOutput = { name: string; action: 'approve' | 'cancel' | 'delete' }

export type FrappeAccountLeaveActError = 'BadRequest'

const operationFrappeAccountLeaveAct: MutationRef<
  FrappeAccountLeaveActInput,
  FrappeAccountLeaveActOutput,
  FrappeAccountLeaveActError
> = {
  id: 'frappe_account_leave_act',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'frappeAccount.actOnLeave',
  method: 'POST',
  path: 'frappe-account/leave/act',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountLeaveAct,
}

export type CalendarGetCalendarEventsOutputCalendarEvent = {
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
  calendars: Array<CalendarGetCalendarEventsOutputEventCalendar>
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
  links: Array<CalendarGetCalendarEventsOutputEventLink>
  participants: Array<CalendarGetCalendarEventsOutputParticipant>
  conferencing?: CalendarGetCalendarEventsOutputConferencing | null
  keywords: Array<string>
}

export type CalendarGetCalendarEventsOutputConferencing = { meeting_id: string; url: string }

export type CalendarGetCalendarEventsOutputEventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type CalendarGetCalendarEventsOutputEventLink = {
  uid: string
  href: string | null
  content_type: string | null
}

export type CalendarGetCalendarEventsOutputParticipant = {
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

export type CalendarGetCalendarEventsInput = {
  account: string
  from_date: string
  to_date: string
  time_zone: string
}

export type CalendarGetCalendarEventsOutput = Array<CalendarGetCalendarEventsOutputCalendarEvent>

export type CalendarGetCalendarEventsError = never

const operationCalendarGetCalendarEvents: QueryRef<
  CalendarGetCalendarEventsInput,
  CalendarGetCalendarEventsOutput,
  CalendarGetCalendarEventsError
> = {
  id: 'calendar.get_calendar_events',
  owner: 'calendar',
  kind: 'query',
  publicName: 'events.window',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.get_calendar_events',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationCalendarGetCalendarEvents,
}

export type GetParticipantAvailabilityOutputPersonAvailability = {
  email: string
  busy: boolean
  away: boolean
}

export type GetParticipantAvailabilityInput = {
  account: string
  emails: Array<string>
  utc_start: string
  utc_end: string
  uid?: string
}

export type GetParticipantAvailabilityOutput =
  Array<GetParticipantAvailabilityOutputPersonAvailability>

export type GetParticipantAvailabilityError = 'PermissionError' | 'ValidationError'

const operationGetParticipantAvailability: QueryRef<
  GetParticipantAvailabilityInput,
  GetParticipantAvailabilityOutput,
  GetParticipantAvailabilityError
> = {
  id: 'get_participant_availability',
  owner: 'calendar',
  kind: 'query',
  publicName: 'availability.participants',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.get_participant_availability',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationGetParticipantAvailability,
}

export type GetCalendarsWithSharedOutputCalendarRow = {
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

export type GetCalendarsWithSharedInput = { account: string }

export type GetCalendarsWithSharedOutput = Array<GetCalendarsWithSharedOutputCalendarRow>

export type GetCalendarsWithSharedError = 'PermissionError' | 'ValidationError'

const operationGetCalendarsWithShared: QueryRef<
  GetCalendarsWithSharedInput,
  GetCalendarsWithSharedOutput,
  GetCalendarsWithSharedError
> = {
  id: 'get_calendars_with_shared',
  owner: 'calendar',
  kind: 'query',
  publicName: 'calendars.list',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.get_calendars_with_shared',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationGetCalendarsWithShared,
}

export type GetCalendarEventsWithSharedOutputCalendarEvent = {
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
  calendars: Array<GetCalendarEventsWithSharedOutputEventCalendar>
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
  links: Array<GetCalendarEventsWithSharedOutputEventLink>
  participants: Array<GetCalendarEventsWithSharedOutputParticipant>
  conferencing?: GetCalendarEventsWithSharedOutputConferencing | null
  keywords: Array<string>
}

export type GetCalendarEventsWithSharedOutputConferencing = { meeting_id: string; url: string }

export type GetCalendarEventsWithSharedOutputEventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type GetCalendarEventsWithSharedOutputEventLink = {
  uid: string
  href: string | null
  content_type: string | null
}

export type GetCalendarEventsWithSharedOutputParticipant = {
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

export type GetCalendarEventsWithSharedInput = {
  account: string
  from_date: string
  to_date: string
  time_zone: string
}

export type GetCalendarEventsWithSharedOutput =
  Array<GetCalendarEventsWithSharedOutputCalendarEvent>

export type GetCalendarEventsWithSharedError = 'PermissionError' | 'ValidationError'

const operationGetCalendarEventsWithShared: QueryRef<
  GetCalendarEventsWithSharedInput,
  GetCalendarEventsWithSharedOutput,
  GetCalendarEventsWithSharedError
> = {
  id: 'get_calendar_events_with_shared',
  owner: 'calendar',
  kind: 'query',
  publicName: 'events.sharedWindow',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.get_calendar_events_with_shared',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationGetCalendarEventsWithShared,
}

export type GetCalendarEventDensityWithSharedOutputDensityRow = {
  start: string
  duration: string
  time_zone: string
  show_without_time: 0 | 1
  calendars: Array<string>
  is_declined: boolean
}

export type GetCalendarEventDensityWithSharedInput = {
  account: string
  from_date: string
  to_date: string
  time_zone: string
}

export type GetCalendarEventDensityWithSharedOutput =
  Array<GetCalendarEventDensityWithSharedOutputDensityRow>

export type GetCalendarEventDensityWithSharedError = 'PermissionError' | 'ValidationError'

const operationGetCalendarEventDensityWithShared: QueryRef<
  GetCalendarEventDensityWithSharedInput,
  GetCalendarEventDensityWithSharedOutput,
  GetCalendarEventDensityWithSharedError
> = {
  id: 'get_calendar_event_density_with_shared',
  owner: 'calendar',
  kind: 'query',
  publicName: 'events.density',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.get_calendar_event_density_with_shared',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).operationGetCalendarEventDensityWithShared,
}

export type SearchCalendarEventsWithSharedOutputCalendarEvent = {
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
  calendars: Array<SearchCalendarEventsWithSharedOutputEventCalendar>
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
  links: Array<SearchCalendarEventsWithSharedOutputEventLink>
  participants: Array<SearchCalendarEventsWithSharedOutputParticipant>
  conferencing?: SearchCalendarEventsWithSharedOutputConferencing | null
  keywords: Array<string>
}

export type SearchCalendarEventsWithSharedOutputConferencing = { meeting_id: string; url: string }

export type SearchCalendarEventsWithSharedOutputEventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type SearchCalendarEventsWithSharedOutputEventLink = {
  uid: string
  href: string | null
  content_type: string | null
}

export type SearchCalendarEventsWithSharedOutputParticipant = {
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

export type SearchCalendarEventsWithSharedInput = {
  account: string
  text?: string | null
  limit?: number
  time_zone?: string | null
  filters?: { [key: string]: unknown } | null
}

export type SearchCalendarEventsWithSharedOutput =
  Array<SearchCalendarEventsWithSharedOutputCalendarEvent>

export type SearchCalendarEventsWithSharedError = 'PermissionError' | 'ValidationError'

const operationSearchCalendarEventsWithShared: QueryRef<
  SearchCalendarEventsWithSharedInput,
  SearchCalendarEventsWithSharedOutput,
  SearchCalendarEventsWithSharedError
> = {
  id: 'search_calendar_events_with_shared',
  owner: 'calendar',
  kind: 'query',
  publicName: 'events.search',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.search_calendar_events_with_shared',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () =>
    (await import('./validators')).operationSearchCalendarEventsWithShared,
}

export type CreateCalendarInput = { account: string; name: string; color?: string | null }

export type CreateCalendarOutput = string

export type CreateCalendarError = 'PermissionError' | 'ValidationError'

const operationCreateCalendar: MutationRef<
  CreateCalendarInput,
  CreateCalendarOutput,
  CreateCalendarError
> = {
  id: 'create_calendar',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'calendars.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.create_calendar',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationCreateCalendar,
}

export type EditCalendarInput = {
  account: string
  id: string
  name?: string | null
  color?: string | null
  default?: boolean
  visible?: boolean | null
}

export type EditCalendarOutput = null

export type EditCalendarError = 'PermissionError' | 'ValidationError'

const operationEditCalendar: MutationRef<EditCalendarInput, EditCalendarOutput, EditCalendarError> =
  {
    id: 'edit_calendar',
    owner: 'calendar',
    kind: 'mutation',
    publicName: 'calendars.update',
    empty: true,
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.calendar.api.edit_calendar',
    prefix: '/api/suite/calendar/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['PermissionError', 'ValidationError'],
    loadValidators: async () => (await import('./validators')).operationEditCalendar,
  }

export type DeleteCalendarInput = { account: string; id: string }

export type DeleteCalendarOutput = null

export type DeleteCalendarError = 'PermissionError' | 'ValidationError'

const operationDeleteCalendar: MutationRef<
  DeleteCalendarInput,
  DeleteCalendarOutput,
  DeleteCalendarError
> = {
  id: 'delete_calendar',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'calendars.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.delete_calendar',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationDeleteCalendar,
}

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

export type AddCalendarEventError = 'PermissionError' | 'ValidationError'

const operationAddCalendarEvent: MutationRef<
  AddCalendarEventInput,
  AddCalendarEventOutput,
  AddCalendarEventError
> = {
  id: 'add_calendar_event',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.create',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.doctype.calendar_event.calendar_event.add_calendar_event',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationAddCalendarEvent,
}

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

export type UpdateCalendarEventError = 'PermissionError' | 'ValidationError'

const operationUpdateCalendarEvent: MutationRef<
  UpdateCalendarEventInput,
  UpdateCalendarEventOutput,
  UpdateCalendarEventError
> = {
  id: 'update_calendar_event',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.update',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.doctype.calendar_event.calendar_event.update_calendar_event',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationUpdateCalendarEvent,
}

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

export type EditCalendarEventError = 'PermissionError' | 'ValidationError'

const operationEditCalendarEvent: MutationRef<
  EditCalendarEventInput,
  EditCalendarEventOutput,
  EditCalendarEventError
> = {
  id: 'edit_calendar_event',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.edit',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.edit_calendar_event',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationEditCalendarEvent,
}

export type UpdateCalendarEventInstanceInput = {
  account: string
  master_id: string
  recurrence_id: string
  patch: { [key: string]: unknown }
  send_scheduling_messages?: boolean
}

export type UpdateCalendarEventInstanceOutput = null

export type UpdateCalendarEventInstanceError = 'PermissionError' | 'ValidationError'

const operationUpdateCalendarEventInstance: MutationRef<
  UpdateCalendarEventInstanceInput,
  UpdateCalendarEventInstanceOutput,
  UpdateCalendarEventInstanceError
> = {
  id: 'update_calendar_event_instance',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.updateInstance',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.doctype.calendar_event.calendar_event.update_calendar_event_instance',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationUpdateCalendarEventInstance,
}

export type DeleteCalendarEventsInput = {
  account: string
  ids: Array<string>
  send_scheduling_messages?: boolean
}

export type DeleteCalendarEventsOutput = null

export type DeleteCalendarEventsError = 'PermissionError' | 'ValidationError'

const operationDeleteCalendarEvents: MutationRef<
  DeleteCalendarEventsInput,
  DeleteCalendarEventsOutput,
  DeleteCalendarEventsError
> = {
  id: 'delete_calendar_events',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.delete',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.doctype.calendar_event.calendar_event.delete_calendar_events',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationDeleteCalendarEvents,
}

export type DeleteCalendarEventInstanceInput = {
  account: string
  master_id: string
  recurrence_id: string
  send_scheduling_messages?: boolean
}

export type DeleteCalendarEventInstanceOutput = null

export type DeleteCalendarEventInstanceError = 'PermissionError' | 'ValidationError'

const operationDeleteCalendarEventInstance: MutationRef<
  DeleteCalendarEventInstanceInput,
  DeleteCalendarEventInstanceOutput,
  DeleteCalendarEventInstanceError
> = {
  id: 'delete_calendar_event_instance',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.deleteInstance',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.doctype.calendar_event.calendar_event.delete_calendar_event_instance',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationDeleteCalendarEventInstance,
}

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

export type SplitCalendarEventSeriesError = 'PermissionError' | 'ValidationError'

const operationSplitCalendarEventSeries: MutationRef<
  SplitCalendarEventSeriesInput,
  SplitCalendarEventSeriesOutput,
  SplitCalendarEventSeriesError
> = {
  id: 'split_calendar_event_series',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.splitSeries',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.split_calendar_event_series',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationSplitCalendarEventSeries,
}

export type DeleteCalendarEventSeriesFromInput = {
  account: string
  master_id: string
  recurrence_id: string
  send_scheduling_messages?: boolean
}

export type DeleteCalendarEventSeriesFromOutput = null

export type DeleteCalendarEventSeriesFromError = 'PermissionError' | 'ValidationError'

const operationDeleteCalendarEventSeriesFrom: MutationRef<
  DeleteCalendarEventSeriesFromInput,
  DeleteCalendarEventSeriesFromOutput,
  DeleteCalendarEventSeriesFromError
> = {
  id: 'delete_calendar_event_series_from',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.deleteFollowing',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.delete_calendar_event_series_from',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationDeleteCalendarEventSeriesFrom,
}

export type RsvpCalendarEventInput = {
  account: string
  id: string
  response: string
  recurrence_id?: string | null
}

export type RsvpCalendarEventOutput = null

export type RsvpCalendarEventError = 'PermissionError' | 'ValidationError'

const operationRsvpCalendarEvent: MutationRef<
  RsvpCalendarEventInput,
  RsvpCalendarEventOutput,
  RsvpCalendarEventError
> = {
  id: 'rsvp_calendar_event',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'events.respond',
  empty: true,
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.rsvp_calendar_event',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationRsvpCalendarEvent,
}

export type GetInviteDetailsOutputCalendarEvent = {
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
  calendars: Array<GetInviteDetailsOutputEventCalendar>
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
  links: Array<GetInviteDetailsOutputEventLink>
  participants: Array<GetInviteDetailsOutputParticipant>
  conferencing?: GetInviteDetailsOutputConferencing | null
  keywords: Array<string>
}

export type GetInviteDetailsOutputConferencing = { meeting_id: string; url: string }

export type GetInviteDetailsOutputEventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type GetInviteDetailsOutputEventLink = {
  uid: string
  href: string | null
  content_type: string | null
}

export type GetInviteDetailsOutputInviteDetails = {
  uid: string
  method: string
  exists: boolean
  event: GetInviteDetailsOutputCalendarEvent
  participant: GetInviteDetailsOutputViewerParticipant | null
}

export type GetInviteDetailsOutputParticipant = {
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

export type GetInviteDetailsOutputViewerParticipant = { uid: string; email: string; status: string }

export type GetInviteDetailsInput = { account: string; blob_id: string }

export type GetInviteDetailsOutput = GetInviteDetailsOutputInviteDetails | null

export type GetInviteDetailsError = never

const operationGetInviteDetails: QueryRef<
  GetInviteDetailsInput,
  GetInviteDetailsOutput,
  GetInviteDetailsError
> = {
  id: 'get_invite_details',
  owner: 'calendar',
  kind: 'query',
  publicName: 'invites.get',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.invites.get_invite_details',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationGetInviteDetails,
}

export type AddInviteToCalendarOutputConferencing = { meeting_id: string; url: string }

export type AddInviteToCalendarOutputEventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type AddInviteToCalendarOutputEventLink = {
  uid: string
  href: string | null
  content_type: string | null
}

export type AddInviteToCalendarOutputParticipant = {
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
  calendars: Array<AddInviteToCalendarOutputEventCalendar>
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
  links: Array<AddInviteToCalendarOutputEventLink>
  participants: Array<AddInviteToCalendarOutputParticipant>
  conferencing?: AddInviteToCalendarOutputConferencing | null
  keywords: Array<string>
}

export type AddInviteToCalendarError = never

const operationAddInviteToCalendar: MutationRef<
  AddInviteToCalendarInput,
  AddInviteToCalendarOutput,
  AddInviteToCalendarError
> = {
  id: 'add_invite_to_calendar',
  owner: 'calendar',
  kind: 'mutation',
  publicName: 'invites.add',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/suite.calendar.api.invites.add_invite_to_calendar',
  prefix: '/api/suite/calendar/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationAddInviteToCalendar,
}

export type RsvpToInviteOutputConferencing = { meeting_id: string; url: string }

export type RsvpToInviteOutputEventCalendar = {
  calendar: string
  calendar_id: string
  calendar_name: string | null
  color: string | null
}

export type RsvpToInviteOutputEventLink = {
  uid: string
  href: string | null
  content_type: string | null
}

export type RsvpToInviteOutputParticipant = {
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
  calendars: Array<RsvpToInviteOutputEventCalendar>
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
  links: Array<RsvpToInviteOutputEventLink>
  participants: Array<RsvpToInviteOutputParticipant>
  conferencing?: RsvpToInviteOutputConferencing | null
  keywords: Array<string>
}

export type RsvpToInviteError = never

const operationRsvpToInvite: MutationRef<RsvpToInviteInput, RsvpToInviteOutput, RsvpToInviteError> =
  {
    id: 'rsvp_to_invite',
    owner: 'calendar',
    kind: 'mutation',
    publicName: 'invites.respond',
    envelope: 'message',
    method: 'POST',
    path: '/api/method/suite.calendar.api.invites.rsvp_to_invite',
    prefix: '/api/suite/calendar/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: [],
    loadValidators: async () => (await import('./validators')).operationRsvpToInvite,
  }

export const api = {
  events: {
    list: operationEventsGet,
    upcoming: operationUpcomingSummary,
    window: operationCalendarGetCalendarEvents,
    sharedWindow: operationGetCalendarEventsWithShared,
    density: operationGetCalendarEventDensityWithShared,
    search: operationSearchCalendarEventsWithShared,
    create: operationAddCalendarEvent,
    update: operationUpdateCalendarEvent,
    edit: operationEditCalendarEvent,
    updateInstance: operationUpdateCalendarEventInstance,
    delete: operationDeleteCalendarEvents,
    deleteInstance: operationDeleteCalendarEventInstance,
    splitSeries: operationSplitCalendarEventSeries,
    deleteFollowing: operationDeleteCalendarEventSeriesFrom,
    respond: operationRsvpCalendarEvent,
  },
  bookingPages: {
    get: operationBookingPageGet,
    slots: operationBookingPageSlots,
    sendCode: operationBookingPageCode,
    book: operationBookingPageBook,
    list: operationBookingPagesList,
    create: operationBookingPageCreate,
    update: operationBookingPagePatch,
    bookings: operationBookingPageBookings,
    forEvent: operationBookedEventGet,
    cancelBooking: operationBookingPageBookingCancel,
    delete: operationBookingPageDelete,
  },
  bookings: {
    get: operationBookingGet,
    slots: operationBookingSlots,
    move: operationBookingMove,
    cancel: operationBookingCancel,
  },
  frappeAccount: {
    events: operationFrappeAccountEvents,
    leaveForm: operationFrappeAccountLeaveForm,
    leaveDays: operationFrappeAccountLeaveDays,
    leaveDaysOff: operationFrappeAccountLeaveDaysOff,
    applyLeave: operationFrappeAccountLeaveApply,
    actOnLeave: operationFrappeAccountLeaveAct,
  },
  availability: {
    participants: operationGetParticipantAvailability,
  },
  calendars: {
    list: operationGetCalendarsWithShared,
    create: operationCreateCalendar,
    update: operationEditCalendar,
    delete: operationDeleteCalendar,
  },
  invites: {
    get: operationGetInviteDetails,
    add: operationAddInviteToCalendar,
    respond: operationRsvpToInvite,
  },
} as const
