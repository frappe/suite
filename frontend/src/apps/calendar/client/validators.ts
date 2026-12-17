// Generated from src/apps/calendar/client/contract.json. Do not edit.
import type { Validators } from '@/platform/transport'
import { assertSchema } from '@/platform/transport/schema'

import type {
  AddCalendarEventInput,
  AddCalendarEventOutput,
  AddInviteToCalendarInput,
  AddInviteToCalendarOutput,
  BookedEventGetInput,
  BookedEventGetOutput,
  BookingCancelInput,
  BookingCancelOutput,
  BookingGetInput,
  BookingGetOutput,
  BookingMoveInput,
  BookingMoveOutput,
  BookingPageBookingCancelInput,
  BookingPageBookingCancelOutput,
  BookingPageBookingsInput,
  BookingPageBookingsOutput,
  BookingPageBookInput,
  BookingPageBookOutput,
  BookingPageCodeInput,
  BookingPageCodeOutput,
  BookingPageCreateInput,
  BookingPageCreateOutput,
  BookingPageDeleteInput,
  BookingPageDeleteOutput,
  BookingPageGetInput,
  BookingPageGetOutput,
  BookingPagePatchInput,
  BookingPagePatchOutput,
  BookingPagesListInput,
  BookingPagesListOutput,
  BookingPageSlotsInput,
  BookingPageSlotsOutput,
  BookingSlotsInput,
  BookingSlotsOutput,
  CalendarGetCalendarEventsInput,
  CalendarGetCalendarEventsOutput,
  CreateCalendarInput,
  CreateCalendarOutput,
  DeleteCalendarEventInstanceInput,
  DeleteCalendarEventInstanceOutput,
  DeleteCalendarEventSeriesFromInput,
  DeleteCalendarEventSeriesFromOutput,
  DeleteCalendarEventsInput,
  DeleteCalendarEventsOutput,
  DeleteCalendarInput,
  DeleteCalendarOutput,
  EditCalendarEventInput,
  EditCalendarEventOutput,
  EditCalendarInput,
  EditCalendarOutput,
  EventsGetInput,
  EventsGetOutput,
  FrappeAccountEventsInput,
  FrappeAccountEventsOutput,
  FrappeAccountLeaveActInput,
  FrappeAccountLeaveActOutput,
  FrappeAccountLeaveApplyInput,
  FrappeAccountLeaveApplyOutput,
  FrappeAccountLeaveDaysInput,
  FrappeAccountLeaveDaysOffInput,
  FrappeAccountLeaveDaysOffOutput,
  FrappeAccountLeaveDaysOutput,
  FrappeAccountLeaveFormInput,
  FrappeAccountLeaveFormOutput,
  GetCalendarEventDensityWithSharedInput,
  GetCalendarEventDensityWithSharedOutput,
  GetCalendarEventsWithSharedInput,
  GetCalendarEventsWithSharedOutput,
  GetCalendarsWithSharedInput,
  GetCalendarsWithSharedOutput,
  GetInviteDetailsInput,
  GetInviteDetailsOutput,
  GetParticipantAvailabilityInput,
  GetParticipantAvailabilityOutput,
  RsvpCalendarEventInput,
  RsvpCalendarEventOutput,
  RsvpToInviteInput,
  RsvpToInviteOutput,
  SearchCalendarEventsWithSharedInput,
  SearchCalendarEventsWithSharedOutput,
  SplitCalendarEventSeriesInput,
  SplitCalendarEventSeriesOutput,
  UpcomingSummaryInput,
  UpcomingSummaryOutput,
  UpdateCalendarEventInput,
  UpdateCalendarEventInstanceInput,
  UpdateCalendarEventInstanceOutput,
  UpdateCalendarEventOutput,
} from './generated'

export const operationEventsGet: Validators<EventsGetInput, EventsGetOutput> = {
  validateInput(value: unknown): asserts value is EventsGetInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          from: { title: 'From', type: 'string' },
          to: { title: 'To', type: 'string' },
          account: { title: 'Account', type: 'string' },
        },
        required: ['from', 'to'],
        additionalProperties: false,
        $defs: {},
      },
      'events_get input',
    )
  },
  validateOutput(value: unknown): asserts value is EventsGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          CalendarEvent: {
            properties: {
              name: { title: 'Name', type: 'string' },
              account: { title: 'Account', type: 'string' },
              id: { title: 'Id', type: 'string' },
              uid: { title: 'Uid', type: 'string' },
              title: { title: 'Title', type: 'string' },
              start: { title: 'Start', type: 'string' },
              duration: { title: 'Duration', type: 'string' },
              time_zone: { title: 'Time Zone', type: 'string' },
              status: { title: 'Status', type: 'string' },
              description: { title: 'Description', type: 'string' },
              show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
              recurrence_id: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Recurrence Id',
              },
              recurrence_rule: {
                anyOf: [
                  { type: 'string' },
                  { additionalProperties: true, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Recurrence Rule',
              },
              organizer: { title: 'Organizer', type: 'string' },
              calendars: {
                items: { $ref: '#/$defs/EventCalendar' },
                title: 'Calendars',
                type: 'array',
              },
              created: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Created' },
              draft: { enum: [0, 1], title: 'Draft', type: 'integer' },
              recurrence_id_time_zone: { title: 'Recurrence Id Time Zone', type: 'string' },
              privacy: { title: 'Privacy', type: 'string' },
              free_busy_status: { title: 'Free Busy Status', type: 'string' },
              locations: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Locations',
                type: 'array',
              },
              alerts: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Alerts',
                type: 'array',
              },
              use_default_alerts: { enum: [0, 1], title: 'Use Default Alerts', type: 'integer' },
              created_utc: { title: 'Created Utc', type: 'string' },
              updated_utc: { title: 'Updated Utc', type: 'string' },
              origin: { title: 'Origin', type: 'boolean' },
              may_invite_self: { enum: [0, 1], title: 'May Invite Self', type: 'integer' },
              may_invite_others: { enum: [0, 1], title: 'May Invite Others', type: 'integer' },
              hide_attendees: { enum: [0, 1], title: 'Hide Attendees', type: 'integer' },
              creation: { title: 'Creation', type: 'string' },
              modified: { title: 'Modified', type: 'string' },
              sequence: { title: 'Sequence', type: 'integer' },
              master_id: { title: 'Master Id', type: 'string' },
              master_start: { title: 'Master Start', type: 'string' },
              master_duration: { title: 'Master Duration', type: 'string' },
              links: { items: { $ref: '#/$defs/EventLink' }, title: 'Links', type: 'array' },
              participants: {
                items: { $ref: '#/$defs/Participant' },
                title: 'Participants',
                type: 'array',
              },
              conferencing: { anyOf: [{ $ref: '#/$defs/Conferencing' }, { type: 'null' }] },
              keywords: { items: { type: 'string' }, title: 'Keywords', type: 'array' },
            },
            required: [
              'name',
              'account',
              'id',
              'uid',
              'title',
              'start',
              'duration',
              'time_zone',
              'status',
              'description',
              'show_without_time',
              'recurrence_id',
              'recurrence_rule',
              'organizer',
              'calendars',
              'created',
              'draft',
              'recurrence_id_time_zone',
              'privacy',
              'free_busy_status',
              'locations',
              'alerts',
              'use_default_alerts',
              'created_utc',
              'updated_utc',
              'origin',
              'may_invite_self',
              'may_invite_others',
              'hide_attendees',
              'creation',
              'modified',
              'sequence',
              'links',
              'participants',
              'keywords',
            ],
            title: 'CalendarEvent',
            type: 'object',
          },
          Conferencing: {
            properties: {
              meeting_id: { title: 'Meeting Id', type: 'string' },
              url: { title: 'Url', type: 'string' },
            },
            required: ['meeting_id', 'url'],
            title: 'Conferencing',
            type: 'object',
          },
          EventCalendar: {
            properties: {
              calendar: { title: 'Calendar', type: 'string' },
              calendar_id: { title: 'Calendar Id', type: 'string' },
              calendar_name: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Calendar Name',
              },
              color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
            },
            required: ['calendar', 'calendar_id', 'calendar_name', 'color'],
            title: 'EventCalendar',
            type: 'object',
          },
          EventLink: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              href: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Href' },
              content_type: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Content Type',
              },
            },
            required: ['uid', 'href', 'content_type'],
            title: 'EventLink',
            type: 'object',
          },
          Participant: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              roles: { additionalProperties: { type: 'boolean' }, title: 'Roles', type: 'object' },
              kind: { title: 'Kind', type: 'string' },
              _name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Name' },
              email: { title: 'Email', type: 'string' },
              schedule_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Schedule Id' },
              send_to: {
                anyOf: [
                  { additionalProperties: { type: 'string' }, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Send To',
              },
              participation_status: { title: 'Participation Status', type: 'string' },
              expect_reply: { enum: [0, 1], title: 'Expect Reply', type: 'integer' },
              description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
              comment: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Comment' },
              schedule_agent: { title: 'Schedule Agent', type: 'string' },
              member_of: {
                additionalProperties: { type: 'boolean' },
                title: 'Member Of',
                type: 'object',
              },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: [
              'uid',
              'roles',
              'kind',
              '_name',
              'email',
              'schedule_id',
              'send_to',
              'participation_status',
              'expect_reply',
              'description',
              'comment',
              'schedule_agent',
              'member_of',
            ],
            title: 'Participant',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/CalendarEvent' },
        type: 'array',
      },
      'events_get output',
    )
  },
}

export const operationUpcomingSummary: Validators<UpcomingSummaryInput, UpcomingSummaryOutput> = {
  validateInput(value: unknown): asserts value is UpcomingSummaryInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          from: { title: 'From', type: 'string' },
          to: { title: 'To', type: 'string' },
        },
        required: ['from', 'to'],
        additionalProperties: false,
        $defs: {},
      },
      'upcoming_summary input',
    )
  },
  validateOutput(value: unknown): asserts value is UpcomingSummaryOutput {
    assertSchema(
      value,
      {
        $defs: {
          AccountUpcoming: {
            properties: {
              name: { title: 'Name', type: 'string' },
              upcoming: { title: 'Upcoming', type: 'integer' },
              personal: { title: 'Personal', type: 'boolean' },
            },
            required: ['name', 'upcoming', 'personal'],
            title: 'AccountUpcoming',
            type: 'object',
          },
        },
        properties: {
          upcoming: { title: 'Upcoming', type: 'integer' },
          accounts: {
            items: { $ref: '#/$defs/AccountUpcoming' },
            title: 'Accounts',
            type: 'array',
          },
        },
        required: ['upcoming', 'accounts'],
        title: 'UpcomingSummary',
        type: 'object',
      },
      'upcoming_summary output',
    )
  },
}

export const operationBookingPageGet: Validators<BookingPageGetInput, BookingPageGetOutput> = {
  validateInput(value: unknown): asserts value is BookingPageGetInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { slug: { type: 'string' } },
        required: ['slug'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_page_get input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingPageGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          BookingHost: {
            properties: {
              full_name: { title: 'Full Name', type: 'string' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: ['full_name', 'user_image'],
            title: 'BookingHost',
            type: 'object',
          },
          BookingQuestion: {
            properties: {
              id: { title: 'Id', type: 'string' },
              label: { title: 'Label', type: 'string' },
              kind: { enum: ['Short text', 'Long text', 'Phone'], title: 'Kind', type: 'string' },
              required: { title: 'Required', type: 'boolean' },
            },
            required: ['id', 'label', 'kind', 'required'],
            title: 'BookingQuestion',
            type: 'object',
          },
        },
        description: 'What a booker sees of a page. Nothing of what the host is doing.',
        properties: {
          slug: { title: 'Slug', type: 'string' },
          title: { title: 'Title', type: 'string' },
          description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
          length_minutes: { title: 'Length Minutes', type: 'integer' },
          hosts: { items: { $ref: '#/$defs/BookingHost' }, title: 'Hosts', type: 'array' },
          questions: {
            items: { $ref: '#/$defs/BookingQuestion' },
            title: 'Questions',
            type: 'array',
          },
          verify_email: { title: 'Verify Email', type: 'boolean' },
        },
        required: [
          'slug',
          'title',
          'description',
          'length_minutes',
          'hosts',
          'questions',
          'verify_email',
        ],
        title: 'BookingPage',
        type: 'object',
      },
      'booking_page_get output',
    )
  },
}

export const operationBookingPageSlots: Validators<BookingPageSlotsInput, BookingPageSlotsOutput> =
  {
    validateInput(value: unknown): asserts value is BookingPageSlotsInput {
      assertSchema(
        value,
        {
          type: 'object',
          properties: {
            from: { title: 'From', type: 'string' },
            to: { title: 'To', type: 'string' },
            slug: { type: 'string' },
          },
          required: ['from', 'to', 'slug'],
          additionalProperties: false,
          $defs: {},
        },
        'booking_page_slots input',
      )
    },
    validateOutput(value: unknown): asserts value is BookingPageSlotsOutput {
      assertSchema(
        value,
        {
          properties: {
            slots: { items: { type: 'string' }, title: 'Slots', type: 'array' },
            bookable_until: { title: 'Bookable Until', type: 'string' },
          },
          required: ['slots', 'bookable_until'],
          title: 'BookingSlots',
          type: 'object',
        },
        'booking_page_slots output',
      )
    },
  }

export const operationBookingPageCode: Validators<BookingPageCodeInput, BookingPageCodeOutput> = {
  validateInput(value: unknown): asserts value is BookingPageCodeInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { email: { title: 'Email', type: 'string' }, slug: { type: 'string' } },
        required: ['email', 'slug'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_page_code input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingPageCodeOutput {
    assertSchema(
      value,
      {
        properties: { sent: { title: 'Sent', type: 'boolean' } },
        required: ['sent'],
        title: 'Sent',
        type: 'object',
      },
      'booking_page_code output',
    )
  },
}

export const operationBookingPageBook: Validators<BookingPageBookInput, BookingPageBookOutput> = {
  validateInput(value: unknown): asserts value is BookingPageBookInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          start: { title: 'Start', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
          name: { title: 'Name', type: 'string' },
          email: { title: 'Email', type: 'string' },
          answers: { additionalProperties: { type: 'string' }, title: 'Answers', type: 'object' },
          code: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Code' },
          slot_hint: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Slot Hint' },
          slug: { type: 'string' },
        },
        required: ['start', 'time_zone', 'name', 'email', 'slug'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_page_book input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingPageBookOutput {
    assertSchema(
      value,
      {
        properties: {
          start: { title: 'Start', type: 'string' },
          end: { title: 'End', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
        },
        required: ['start', 'end', 'time_zone'],
        title: 'BookingMade',
        type: 'object',
      },
      'booking_page_book output',
    )
  },
}

export const operationBookingGet: Validators<BookingGetInput, BookingGetOutput> = {
  validateInput(value: unknown): asserts value is BookingGetInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { token: { type: 'string' } },
        required: ['token'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_get input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          BookingHost: {
            properties: {
              full_name: { title: 'Full Name', type: 'string' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: ['full_name', 'user_image'],
            title: 'BookingHost',
            type: 'object',
          },
        },
        description:
          "A booking as the link in the booker's email shows it. `closed` says why it cannot be\nmoved online, when it cannot: too close to its start, its page is off or gone (it can still\nbe cancelled), or its host can no longer sign in.",
        properties: {
          title: { title: 'Title', type: 'string' },
          slug: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Slug' },
          host: { $ref: '#/$defs/BookingHost' },
          host_email: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Host Email' },
          start: { title: 'Start', type: 'string' },
          end: { title: 'End', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
          length_minutes: { title: 'Length Minutes', type: 'integer' },
          cancelled: { title: 'Cancelled', type: 'boolean' },
          can_move: { title: 'Can Move', type: 'boolean' },
          can_cancel: { title: 'Can Cancel', type: 'boolean' },
          closed: {
            anyOf: [
              { enum: ['too_late', 'page_off', 'host_unavailable'], type: 'string' },
              { type: 'null' },
            ],
            title: 'Closed',
          },
          meet_url: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Meet Url' },
        },
        required: [
          'title',
          'slug',
          'host',
          'host_email',
          'start',
          'end',
          'time_zone',
          'length_minutes',
          'cancelled',
          'can_move',
          'can_cancel',
          'closed',
          'meet_url',
        ],
        title: 'BookingDetails',
        type: 'object',
      },
      'booking_get output',
    )
  },
}

export const operationBookingSlots: Validators<BookingSlotsInput, BookingSlotsOutput> = {
  validateInput(value: unknown): asserts value is BookingSlotsInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          from: { title: 'From', type: 'string' },
          to: { title: 'To', type: 'string' },
          token: { type: 'string' },
        },
        required: ['from', 'to', 'token'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_slots input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingSlotsOutput {
    assertSchema(
      value,
      {
        properties: {
          slots: { items: { type: 'string' }, title: 'Slots', type: 'array' },
          bookable_until: { title: 'Bookable Until', type: 'string' },
        },
        required: ['slots', 'bookable_until'],
        title: 'BookingSlots',
        type: 'object',
      },
      'booking_slots output',
    )
  },
}

export const operationBookingMove: Validators<BookingMoveInput, BookingMoveOutput> = {
  validateInput(value: unknown): asserts value is BookingMoveInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { start: { title: 'Start', type: 'string' }, token: { type: 'string' } },
        required: ['start', 'token'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_move input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingMoveOutput {
    assertSchema(
      value,
      {
        $defs: {
          BookingHost: {
            properties: {
              full_name: { title: 'Full Name', type: 'string' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: ['full_name', 'user_image'],
            title: 'BookingHost',
            type: 'object',
          },
        },
        description:
          "A booking as the link in the booker's email shows it. `closed` says why it cannot be\nmoved online, when it cannot: too close to its start, its page is off or gone (it can still\nbe cancelled), or its host can no longer sign in.",
        properties: {
          title: { title: 'Title', type: 'string' },
          slug: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Slug' },
          host: { $ref: '#/$defs/BookingHost' },
          host_email: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Host Email' },
          start: { title: 'Start', type: 'string' },
          end: { title: 'End', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
          length_minutes: { title: 'Length Minutes', type: 'integer' },
          cancelled: { title: 'Cancelled', type: 'boolean' },
          can_move: { title: 'Can Move', type: 'boolean' },
          can_cancel: { title: 'Can Cancel', type: 'boolean' },
          closed: {
            anyOf: [
              { enum: ['too_late', 'page_off', 'host_unavailable'], type: 'string' },
              { type: 'null' },
            ],
            title: 'Closed',
          },
          meet_url: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Meet Url' },
        },
        required: [
          'title',
          'slug',
          'host',
          'host_email',
          'start',
          'end',
          'time_zone',
          'length_minutes',
          'cancelled',
          'can_move',
          'can_cancel',
          'closed',
          'meet_url',
        ],
        title: 'BookingDetails',
        type: 'object',
      },
      'booking_move output',
    )
  },
}

export const operationBookingCancel: Validators<BookingCancelInput, BookingCancelOutput> = {
  validateInput(value: unknown): asserts value is BookingCancelInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          reason: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Reason' },
          token: { type: 'string' },
        },
        required: ['token'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_cancel input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingCancelOutput {
    assertSchema(
      value,
      {
        $defs: {
          BookingHost: {
            properties: {
              full_name: { title: 'Full Name', type: 'string' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: ['full_name', 'user_image'],
            title: 'BookingHost',
            type: 'object',
          },
        },
        description:
          "A booking as the link in the booker's email shows it. `closed` says why it cannot be\nmoved online, when it cannot: too close to its start, its page is off or gone (it can still\nbe cancelled), or its host can no longer sign in.",
        properties: {
          title: { title: 'Title', type: 'string' },
          slug: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Slug' },
          host: { $ref: '#/$defs/BookingHost' },
          host_email: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Host Email' },
          start: { title: 'Start', type: 'string' },
          end: { title: 'End', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
          length_minutes: { title: 'Length Minutes', type: 'integer' },
          cancelled: { title: 'Cancelled', type: 'boolean' },
          can_move: { title: 'Can Move', type: 'boolean' },
          can_cancel: { title: 'Can Cancel', type: 'boolean' },
          closed: {
            anyOf: [
              { enum: ['too_late', 'page_off', 'host_unavailable'], type: 'string' },
              { type: 'null' },
            ],
            title: 'Closed',
          },
          meet_url: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Meet Url' },
        },
        required: [
          'title',
          'slug',
          'host',
          'host_email',
          'start',
          'end',
          'time_zone',
          'length_minutes',
          'cancelled',
          'can_move',
          'can_cancel',
          'closed',
          'meet_url',
        ],
        title: 'BookingDetails',
        type: 'object',
      },
      'booking_cancel output',
    )
  },
}

export const operationBookingPagesList: Validators<BookingPagesListInput, BookingPagesListOutput> =
  {
    validateInput(value: unknown): asserts value is BookingPagesListInput {
      assertSchema(
        value,
        { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
        'booking_pages_list input',
      )
    },
    validateOutput(value: unknown): asserts value is BookingPagesListOutput {
      assertSchema(
        value,
        {
          $defs: {
            BookingQuestion: {
              properties: {
                id: { title: 'Id', type: 'string' },
                label: { title: 'Label', type: 'string' },
                kind: { enum: ['Short text', 'Long text', 'Phone'], title: 'Kind', type: 'string' },
                required: { title: 'Required', type: 'boolean' },
              },
              required: ['id', 'label', 'kind', 'required'],
              title: 'BookingQuestion',
              type: 'object',
            },
            HostedBookingPage: {
              description: "A page as its host sees it in Calendar's settings.",
              properties: {
                name: { title: 'Name', type: 'string' },
                title: { title: 'Title', type: 'string' },
                slug: { title: 'Slug', type: 'string' },
                enabled: { title: 'Enabled', type: 'boolean' },
                description: {
                  anyOf: [{ type: 'string' }, { type: 'null' }],
                  title: 'Description',
                },
                length: { title: 'Length', type: 'integer' },
                slot_interval: {
                  enum: ['Length', '15', '30'],
                  title: 'Slot Interval',
                  type: 'string',
                },
                buffer: { title: 'Buffer', type: 'integer' },
                minimum_notice: { title: 'Minimum Notice', type: 'integer' },
                days_ahead: { title: 'Days Ahead', type: 'integer' },
                time_zone: { title: 'Time Zone', type: 'string' },
                weekly_hours: {
                  items: { $ref: '#/$defs/WeeklyHours' },
                  title: 'Weekly Hours',
                  type: 'array',
                },
                questions: {
                  items: { $ref: '#/$defs/BookingQuestion' },
                  title: 'Questions',
                  type: 'array',
                },
                meet: { enum: ['New room', 'One room', 'No room'], title: 'Meet', type: 'string' },
                meet_room: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Meet Room' },
                verify_email: { title: 'Verify Email', type: 'boolean' },
                calendar: { title: 'Calendar', type: 'string' },
              },
              required: [
                'name',
                'title',
                'slug',
                'enabled',
                'description',
                'length',
                'slot_interval',
                'buffer',
                'minimum_notice',
                'days_ahead',
                'time_zone',
                'weekly_hours',
                'questions',
                'meet',
                'meet_room',
                'verify_email',
                'calendar',
              ],
              title: 'HostedBookingPage',
              type: 'object',
            },
            WeeklyHours: {
              description:
                "One range of a page's weekly hours, as wall-clock `HH:MM` in the page's zone. An end of\n`00:00` is the midnight that ends the day.",
              properties: {
                weekday: {
                  enum: [
                    'Monday',
                    'Tuesday',
                    'Wednesday',
                    'Thursday',
                    'Friday',
                    'Saturday',
                    'Sunday',
                  ],
                  title: 'Weekday',
                  type: 'string',
                },
                start_time: { title: 'Start Time', type: 'string' },
                end_time: { title: 'End Time', type: 'string' },
              },
              required: ['weekday', 'start_time', 'end_time'],
              title: 'WeeklyHours',
              type: 'object',
            },
          },
          items: { $ref: '#/$defs/HostedBookingPage' },
          type: 'array',
        },
        'booking_pages_list output',
      )
    },
  }

export const operationBookingPageCreate: Validators<
  BookingPageCreateInput,
  BookingPageCreateOutput
> = {
  validateInput(value: unknown): asserts value is BookingPageCreateInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          title: { title: 'Title', type: 'string' },
          slug: { title: 'Slug', type: 'string' },
          enabled: { title: 'Enabled', type: 'boolean' },
          description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
          length: { title: 'Length', type: 'integer' },
          slot_interval: { enum: ['Length', '15', '30'], title: 'Slot Interval', type: 'string' },
          buffer: { title: 'Buffer', type: 'integer' },
          minimum_notice: { title: 'Minimum Notice', type: 'integer' },
          days_ahead: { title: 'Days Ahead', type: 'integer' },
          time_zone: { title: 'Time Zone', type: 'string' },
          weekly_hours: {
            items: { $ref: '#/$defs/WeeklyHours' },
            title: 'Weekly Hours',
            type: 'array',
          },
          questions: { items: { $ref: '#/$defs/PageQuestion' }, title: 'Questions', type: 'array' },
          meet: { enum: ['New room', 'One room', 'No room'], title: 'Meet', type: 'string' },
          meet_room: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Meet Room' },
          verify_email: { title: 'Verify Email', type: 'boolean' },
          calendar: { title: 'Calendar', type: 'string' },
        },
        required: ['title'],
        additionalProperties: false,
        $defs: {
          PageQuestion: {
            description:
              "One of the host's own questions. `id` names a question the page already has; a question\nsent without one is new.",
            properties: {
              id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Id' },
              label: { title: 'Label', type: 'string' },
              kind: { enum: ['Short text', 'Long text', 'Phone'], title: 'Kind', type: 'string' },
              required: { title: 'Required', type: 'boolean' },
            },
            required: ['label', 'kind', 'required'],
            title: 'PageQuestion',
            type: 'object',
          },
          WeeklyHours: {
            description:
              "One range of a page's weekly hours, as wall-clock `HH:MM` in the page's zone. An end of\n`00:00` is the midnight that ends the day.",
            properties: {
              weekday: {
                enum: [
                  'Monday',
                  'Tuesday',
                  'Wednesday',
                  'Thursday',
                  'Friday',
                  'Saturday',
                  'Sunday',
                ],
                title: 'Weekday',
                type: 'string',
              },
              start_time: { title: 'Start Time', type: 'string' },
              end_time: { title: 'End Time', type: 'string' },
            },
            required: ['weekday', 'start_time', 'end_time'],
            title: 'WeeklyHours',
            type: 'object',
          },
        },
      },
      'booking_page_create input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingPageCreateOutput {
    assertSchema(
      value,
      {
        $defs: {
          BookingQuestion: {
            properties: {
              id: { title: 'Id', type: 'string' },
              label: { title: 'Label', type: 'string' },
              kind: { enum: ['Short text', 'Long text', 'Phone'], title: 'Kind', type: 'string' },
              required: { title: 'Required', type: 'boolean' },
            },
            required: ['id', 'label', 'kind', 'required'],
            title: 'BookingQuestion',
            type: 'object',
          },
          WeeklyHours: {
            description:
              "One range of a page's weekly hours, as wall-clock `HH:MM` in the page's zone. An end of\n`00:00` is the midnight that ends the day.",
            properties: {
              weekday: {
                enum: [
                  'Monday',
                  'Tuesday',
                  'Wednesday',
                  'Thursday',
                  'Friday',
                  'Saturday',
                  'Sunday',
                ],
                title: 'Weekday',
                type: 'string',
              },
              start_time: { title: 'Start Time', type: 'string' },
              end_time: { title: 'End Time', type: 'string' },
            },
            required: ['weekday', 'start_time', 'end_time'],
            title: 'WeeklyHours',
            type: 'object',
          },
        },
        description: "A page as its host sees it in Calendar's settings.",
        properties: {
          name: { title: 'Name', type: 'string' },
          title: { title: 'Title', type: 'string' },
          slug: { title: 'Slug', type: 'string' },
          enabled: { title: 'Enabled', type: 'boolean' },
          description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
          length: { title: 'Length', type: 'integer' },
          slot_interval: { enum: ['Length', '15', '30'], title: 'Slot Interval', type: 'string' },
          buffer: { title: 'Buffer', type: 'integer' },
          minimum_notice: { title: 'Minimum Notice', type: 'integer' },
          days_ahead: { title: 'Days Ahead', type: 'integer' },
          time_zone: { title: 'Time Zone', type: 'string' },
          weekly_hours: {
            items: { $ref: '#/$defs/WeeklyHours' },
            title: 'Weekly Hours',
            type: 'array',
          },
          questions: {
            items: { $ref: '#/$defs/BookingQuestion' },
            title: 'Questions',
            type: 'array',
          },
          meet: { enum: ['New room', 'One room', 'No room'], title: 'Meet', type: 'string' },
          meet_room: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Meet Room' },
          verify_email: { title: 'Verify Email', type: 'boolean' },
          calendar: { title: 'Calendar', type: 'string' },
        },
        required: [
          'name',
          'title',
          'slug',
          'enabled',
          'description',
          'length',
          'slot_interval',
          'buffer',
          'minimum_notice',
          'days_ahead',
          'time_zone',
          'weekly_hours',
          'questions',
          'meet',
          'meet_room',
          'verify_email',
          'calendar',
        ],
        title: 'HostedBookingPage',
        type: 'object',
      },
      'booking_page_create output',
    )
  },
}

export const operationBookingPagePatch: Validators<BookingPagePatchInput, BookingPagePatchOutput> =
  {
    validateInput(value: unknown): asserts value is BookingPagePatchInput {
      assertSchema(
        value,
        {
          type: 'object',
          properties: {
            title: { title: 'Title', type: 'string' },
            slug: { title: 'Slug', type: 'string' },
            enabled: { title: 'Enabled', type: 'boolean' },
            description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
            length: { title: 'Length', type: 'integer' },
            slot_interval: { enum: ['Length', '15', '30'], title: 'Slot Interval', type: 'string' },
            buffer: { title: 'Buffer', type: 'integer' },
            minimum_notice: { title: 'Minimum Notice', type: 'integer' },
            days_ahead: { title: 'Days Ahead', type: 'integer' },
            time_zone: { title: 'Time Zone', type: 'string' },
            weekly_hours: {
              items: { $ref: '#/$defs/WeeklyHours' },
              title: 'Weekly Hours',
              type: 'array',
            },
            questions: {
              items: { $ref: '#/$defs/PageQuestion' },
              title: 'Questions',
              type: 'array',
            },
            meet: { enum: ['New room', 'One room', 'No room'], title: 'Meet', type: 'string' },
            meet_room: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Meet Room' },
            verify_email: { title: 'Verify Email', type: 'boolean' },
            calendar: { title: 'Calendar', type: 'string' },
            page: { type: 'string' },
          },
          required: ['page'],
          additionalProperties: false,
          $defs: {
            PageQuestion: {
              description:
                "One of the host's own questions. `id` names a question the page already has; a question\nsent without one is new.",
              properties: {
                id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Id' },
                label: { title: 'Label', type: 'string' },
                kind: { enum: ['Short text', 'Long text', 'Phone'], title: 'Kind', type: 'string' },
                required: { title: 'Required', type: 'boolean' },
              },
              required: ['label', 'kind', 'required'],
              title: 'PageQuestion',
              type: 'object',
            },
            WeeklyHours: {
              description:
                "One range of a page's weekly hours, as wall-clock `HH:MM` in the page's zone. An end of\n`00:00` is the midnight that ends the day.",
              properties: {
                weekday: {
                  enum: [
                    'Monday',
                    'Tuesday',
                    'Wednesday',
                    'Thursday',
                    'Friday',
                    'Saturday',
                    'Sunday',
                  ],
                  title: 'Weekday',
                  type: 'string',
                },
                start_time: { title: 'Start Time', type: 'string' },
                end_time: { title: 'End Time', type: 'string' },
              },
              required: ['weekday', 'start_time', 'end_time'],
              title: 'WeeklyHours',
              type: 'object',
            },
          },
        },
        'booking_page_patch input',
      )
    },
    validateOutput(value: unknown): asserts value is BookingPagePatchOutput {
      assertSchema(
        value,
        {
          $defs: {
            BookingQuestion: {
              properties: {
                id: { title: 'Id', type: 'string' },
                label: { title: 'Label', type: 'string' },
                kind: { enum: ['Short text', 'Long text', 'Phone'], title: 'Kind', type: 'string' },
                required: { title: 'Required', type: 'boolean' },
              },
              required: ['id', 'label', 'kind', 'required'],
              title: 'BookingQuestion',
              type: 'object',
            },
            WeeklyHours: {
              description:
                "One range of a page's weekly hours, as wall-clock `HH:MM` in the page's zone. An end of\n`00:00` is the midnight that ends the day.",
              properties: {
                weekday: {
                  enum: [
                    'Monday',
                    'Tuesday',
                    'Wednesday',
                    'Thursday',
                    'Friday',
                    'Saturday',
                    'Sunday',
                  ],
                  title: 'Weekday',
                  type: 'string',
                },
                start_time: { title: 'Start Time', type: 'string' },
                end_time: { title: 'End Time', type: 'string' },
              },
              required: ['weekday', 'start_time', 'end_time'],
              title: 'WeeklyHours',
              type: 'object',
            },
          },
          description: "A page as its host sees it in Calendar's settings.",
          properties: {
            name: { title: 'Name', type: 'string' },
            title: { title: 'Title', type: 'string' },
            slug: { title: 'Slug', type: 'string' },
            enabled: { title: 'Enabled', type: 'boolean' },
            description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
            length: { title: 'Length', type: 'integer' },
            slot_interval: { enum: ['Length', '15', '30'], title: 'Slot Interval', type: 'string' },
            buffer: { title: 'Buffer', type: 'integer' },
            minimum_notice: { title: 'Minimum Notice', type: 'integer' },
            days_ahead: { title: 'Days Ahead', type: 'integer' },
            time_zone: { title: 'Time Zone', type: 'string' },
            weekly_hours: {
              items: { $ref: '#/$defs/WeeklyHours' },
              title: 'Weekly Hours',
              type: 'array',
            },
            questions: {
              items: { $ref: '#/$defs/BookingQuestion' },
              title: 'Questions',
              type: 'array',
            },
            meet: { enum: ['New room', 'One room', 'No room'], title: 'Meet', type: 'string' },
            meet_room: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Meet Room' },
            verify_email: { title: 'Verify Email', type: 'boolean' },
            calendar: { title: 'Calendar', type: 'string' },
          },
          required: [
            'name',
            'title',
            'slug',
            'enabled',
            'description',
            'length',
            'slot_interval',
            'buffer',
            'minimum_notice',
            'days_ahead',
            'time_zone',
            'weekly_hours',
            'questions',
            'meet',
            'meet_room',
            'verify_email',
            'calendar',
          ],
          title: 'HostedBookingPage',
          type: 'object',
        },
        'booking_page_patch output',
      )
    },
  }

export const operationBookingPageBookings: Validators<
  BookingPageBookingsInput,
  BookingPageBookingsOutput
> = {
  validateInput(value: unknown): asserts value is BookingPageBookingsInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { page: { type: 'string' } },
        required: ['page'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_page_bookings input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingPageBookingsOutput {
    assertSchema(
      value,
      {
        $defs: {
          BookingAnswer: {
            properties: {
              question: { title: 'Question', type: 'string' },
              answer: { title: 'Answer', type: 'string' },
            },
            required: ['question', 'answer'],
            title: 'BookingAnswer',
            type: 'object',
          },
          HostedBooking: {
            description: "A booking on one of the host's pages, as Calendar lists them.",
            properties: {
              name: { title: 'Name', type: 'string' },
              booker_name: { title: 'Booker Name', type: 'string' },
              booker_email: { title: 'Booker Email', type: 'string' },
              start: { title: 'Start', type: 'string' },
              end: { title: 'End', type: 'string' },
              cancelled: { title: 'Cancelled', type: 'boolean' },
              cancel_reason: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Cancel Reason',
              },
              answers: {
                items: { $ref: '#/$defs/BookingAnswer' },
                title: 'Answers',
                type: 'array',
              },
              account: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Account' },
              event_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Event Id' },
            },
            required: [
              'name',
              'booker_name',
              'booker_email',
              'start',
              'end',
              'cancelled',
              'cancel_reason',
              'answers',
              'account',
              'event_id',
            ],
            title: 'HostedBooking',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/HostedBooking' },
        type: 'array',
      },
      'booking_page_bookings output',
    )
  },
}

export const operationBookedEventGet: Validators<BookedEventGetInput, BookedEventGetOutput> = {
  validateInput(value: unknown): asserts value is BookedEventGetInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { event: { type: 'string' } },
        required: ['event'],
        additionalProperties: false,
        $defs: {},
      },
      'booked_event_get input',
    )
  },
  validateOutput(value: unknown): asserts value is BookedEventGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          BookingAnswer: {
            properties: {
              question: { title: 'Question', type: 'string' },
              answer: { title: 'Answer', type: 'string' },
            },
            required: ['question', 'answer'],
            title: 'BookingAnswer',
            type: 'object',
          },
          EventBooking: {
            description: "The booking an event on the host's calendar came from.",
            properties: {
              page: { title: 'Page', type: 'string' },
              page_title: { title: 'Page Title', type: 'string' },
              booking: { $ref: '#/$defs/HostedBooking' },
            },
            required: ['page', 'page_title', 'booking'],
            title: 'EventBooking',
            type: 'object',
          },
          HostedBooking: {
            description: "A booking on one of the host's pages, as Calendar lists them.",
            properties: {
              name: { title: 'Name', type: 'string' },
              booker_name: { title: 'Booker Name', type: 'string' },
              booker_email: { title: 'Booker Email', type: 'string' },
              start: { title: 'Start', type: 'string' },
              end: { title: 'End', type: 'string' },
              cancelled: { title: 'Cancelled', type: 'boolean' },
              cancel_reason: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Cancel Reason',
              },
              answers: {
                items: { $ref: '#/$defs/BookingAnswer' },
                title: 'Answers',
                type: 'array',
              },
              account: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Account' },
              event_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Event Id' },
            },
            required: [
              'name',
              'booker_name',
              'booker_email',
              'start',
              'end',
              'cancelled',
              'cancel_reason',
              'answers',
              'account',
              'event_id',
            ],
            title: 'HostedBooking',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/EventBooking' },
        type: 'array',
      },
      'booked_event_get output',
    )
  },
}

export const operationBookingPageBookingCancel: Validators<
  BookingPageBookingCancelInput,
  BookingPageBookingCancelOutput
> = {
  validateInput(value: unknown): asserts value is BookingPageBookingCancelInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          reason: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Reason' },
          page: { type: 'string' },
          booking: { type: 'string' },
        },
        required: ['page', 'booking'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_page_booking_cancel input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingPageBookingCancelOutput {
    assertSchema(
      value,
      {
        $defs: {
          BookingAnswer: {
            properties: {
              question: { title: 'Question', type: 'string' },
              answer: { title: 'Answer', type: 'string' },
            },
            required: ['question', 'answer'],
            title: 'BookingAnswer',
            type: 'object',
          },
        },
        description: "A booking on one of the host's pages, as Calendar lists them.",
        properties: {
          name: { title: 'Name', type: 'string' },
          booker_name: { title: 'Booker Name', type: 'string' },
          booker_email: { title: 'Booker Email', type: 'string' },
          start: { title: 'Start', type: 'string' },
          end: { title: 'End', type: 'string' },
          cancelled: { title: 'Cancelled', type: 'boolean' },
          cancel_reason: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Cancel Reason' },
          answers: { items: { $ref: '#/$defs/BookingAnswer' }, title: 'Answers', type: 'array' },
          account: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Account' },
          event_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Event Id' },
        },
        required: [
          'name',
          'booker_name',
          'booker_email',
          'start',
          'end',
          'cancelled',
          'cancel_reason',
          'answers',
          'account',
          'event_id',
        ],
        title: 'HostedBooking',
        type: 'object',
      },
      'booking_page_booking_cancel output',
    )
  },
}

export const operationBookingPageDelete: Validators<
  BookingPageDeleteInput,
  BookingPageDeleteOutput
> = {
  validateInput(value: unknown): asserts value is BookingPageDeleteInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { page: { type: 'string' } },
        required: ['page'],
        additionalProperties: false,
        $defs: {},
      },
      'booking_page_delete input',
    )
  },
  validateOutput(value: unknown): asserts value is BookingPageDeleteOutput {
    assertSchema(
      value,
      {
        properties: { count: { title: 'Count', type: 'integer' } },
        required: ['count'],
        title: 'Count',
        type: 'object',
      },
      'booking_page_delete output',
    )
  },
}

export const operationFrappeAccountEvents: Validators<
  FrappeAccountEventsInput,
  FrappeAccountEventsOutput
> = {
  validateInput(value: unknown): asserts value is FrappeAccountEventsInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          from: { title: 'From', type: 'string' },
          to: { title: 'To', type: 'string' },
        },
        required: ['from', 'to'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe_account_events input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeAccountEventsOutput {
    assertSchema(
      value,
      {
        $defs: {
          Conferencing: {
            properties: {
              meeting_id: { title: 'Meeting Id', type: 'string' },
              url: { title: 'Url', type: 'string' },
            },
            required: ['meeting_id', 'url'],
            title: 'Conferencing',
            type: 'object',
          },
          EventCalendar: {
            properties: {
              calendar: { title: 'Calendar', type: 'string' },
              calendar_id: { title: 'Calendar Id', type: 'string' },
              calendar_name: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Calendar Name',
              },
              color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
            },
            required: ['calendar', 'calendar_id', 'calendar_name', 'color'],
            title: 'EventCalendar',
            type: 'object',
          },
          EventLink: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              href: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Href' },
              content_type: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Content Type',
              },
            },
            required: ['uid', 'href', 'content_type'],
            title: 'EventLink',
            type: 'object',
          },
          FrappeEvent: {
            properties: {
              name: { title: 'Name', type: 'string' },
              account: { title: 'Account', type: 'string' },
              id: { title: 'Id', type: 'string' },
              uid: { title: 'Uid', type: 'string' },
              title: { title: 'Title', type: 'string' },
              start: { title: 'Start', type: 'string' },
              duration: { title: 'Duration', type: 'string' },
              time_zone: { title: 'Time Zone', type: 'string' },
              status: { title: 'Status', type: 'string' },
              description: { title: 'Description', type: 'string' },
              show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
              recurrence_id: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Recurrence Id',
              },
              recurrence_rule: {
                anyOf: [
                  { type: 'string' },
                  { additionalProperties: true, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Recurrence Rule',
              },
              organizer: { title: 'Organizer', type: 'string' },
              calendars: {
                items: { $ref: '#/$defs/EventCalendar' },
                title: 'Calendars',
                type: 'array',
              },
              created: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Created' },
              draft: { enum: [0, 1], title: 'Draft', type: 'integer' },
              recurrence_id_time_zone: { title: 'Recurrence Id Time Zone', type: 'string' },
              privacy: { title: 'Privacy', type: 'string' },
              free_busy_status: { title: 'Free Busy Status', type: 'string' },
              locations: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Locations',
                type: 'array',
              },
              alerts: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Alerts',
                type: 'array',
              },
              use_default_alerts: { enum: [0, 1], title: 'Use Default Alerts', type: 'integer' },
              created_utc: { title: 'Created Utc', type: 'string' },
              updated_utc: { title: 'Updated Utc', type: 'string' },
              origin: { title: 'Origin', type: 'boolean' },
              may_invite_self: { enum: [0, 1], title: 'May Invite Self', type: 'integer' },
              may_invite_others: { enum: [0, 1], title: 'May Invite Others', type: 'integer' },
              hide_attendees: { enum: [0, 1], title: 'Hide Attendees', type: 'integer' },
              creation: { title: 'Creation', type: 'string' },
              modified: { title: 'Modified', type: 'string' },
              sequence: { title: 'Sequence', type: 'integer' },
              master_id: { title: 'Master Id', type: 'string' },
              master_start: { title: 'Master Start', type: 'string' },
              master_duration: { title: 'Master Duration', type: 'string' },
              links: { items: { $ref: '#/$defs/EventLink' }, title: 'Links', type: 'array' },
              participants: {
                items: { $ref: '#/$defs/Participant' },
                title: 'Participants',
                type: 'array',
              },
              conferencing: { anyOf: [{ $ref: '#/$defs/Conferencing' }, { type: 'null' }] },
              keywords: { items: { type: 'string' }, title: 'Keywords', type: 'array' },
              may_act: { $ref: '#/$defs/LeaveActions' },
              approver: { title: 'Approver', type: 'string' },
            },
            required: [
              'name',
              'account',
              'id',
              'uid',
              'title',
              'start',
              'duration',
              'time_zone',
              'status',
              'description',
              'show_without_time',
              'recurrence_id',
              'recurrence_rule',
              'organizer',
              'calendars',
              'created',
              'draft',
              'recurrence_id_time_zone',
              'privacy',
              'free_busy_status',
              'locations',
              'alerts',
              'use_default_alerts',
              'created_utc',
              'updated_utc',
              'origin',
              'may_invite_self',
              'may_invite_others',
              'hide_attendees',
              'creation',
              'modified',
              'sequence',
              'links',
              'participants',
              'keywords',
              'may_act',
              'approver',
            ],
            title: 'FrappeEvent',
            type: 'object',
          },
          LeaveActions: {
            properties: {
              approve: { title: 'Approve', type: 'boolean' },
              cancel: { title: 'Cancel', type: 'boolean' },
              delete: { title: 'Delete', type: 'boolean' },
            },
            required: ['approve', 'cancel', 'delete'],
            title: 'LeaveActions',
            type: 'object',
          },
          Participant: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              roles: { additionalProperties: { type: 'boolean' }, title: 'Roles', type: 'object' },
              kind: { title: 'Kind', type: 'string' },
              _name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Name' },
              email: { title: 'Email', type: 'string' },
              schedule_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Schedule Id' },
              send_to: {
                anyOf: [
                  { additionalProperties: { type: 'string' }, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Send To',
              },
              participation_status: { title: 'Participation Status', type: 'string' },
              expect_reply: { enum: [0, 1], title: 'Expect Reply', type: 'integer' },
              description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
              comment: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Comment' },
              schedule_agent: { title: 'Schedule Agent', type: 'string' },
              member_of: {
                additionalProperties: { type: 'boolean' },
                title: 'Member Of',
                type: 'object',
              },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: [
              'uid',
              'roles',
              'kind',
              '_name',
              'email',
              'schedule_id',
              'send_to',
              'participation_status',
              'expect_reply',
              'description',
              'comment',
              'schedule_agent',
              'member_of',
            ],
            title: 'Participant',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/FrappeEvent' },
        type: 'array',
      },
      'frappe_account_events output',
    )
  },
}

export const operationFrappeAccountLeaveForm: Validators<
  FrappeAccountLeaveFormInput,
  FrappeAccountLeaveFormOutput
> = {
  validateInput(value: unknown): asserts value is FrappeAccountLeaveFormInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { on: { title: 'On', type: 'string' } },
        required: ['on'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe_account_leave_form input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeAccountLeaveFormOutput {
    assertSchema(
      value,
      {
        $defs: {
          LeaveApprover: {
            properties: {
              email: { title: 'Email', type: 'string' },
              full_name: { title: 'Full Name', type: 'string' },
            },
            required: ['email', 'full_name'],
            title: 'LeaveApprover',
            type: 'object',
          },
          LeaveType: {
            properties: {
              name: { title: 'Name', type: 'string' },
              balance: { anyOf: [{ type: 'number' }, { type: 'null' }], title: 'Balance' },
              counts_holidays: {
                anyOf: [{ type: 'boolean' }, { type: 'null' }],
                title: 'Counts Holidays',
              },
            },
            required: ['name', 'balance', 'counts_holidays'],
            title: 'LeaveType',
            type: 'object',
          },
        },
        properties: {
          leave_types: {
            items: { $ref: '#/$defs/LeaveType' },
            title: 'Leave Types',
            type: 'array',
          },
          approver: { anyOf: [{ $ref: '#/$defs/LeaveApprover' }, { type: 'null' }] },
          approvers: {
            items: { $ref: '#/$defs/LeaveApprover' },
            title: 'Approvers',
            type: 'array',
          },
          reason_required: { title: 'Reason Required', type: 'boolean' },
        },
        required: ['leave_types', 'approver', 'approvers', 'reason_required'],
        title: 'LeaveForm',
        type: 'object',
      },
      'frappe_account_leave_form output',
    )
  },
}

export const operationFrappeAccountLeaveDays: Validators<
  FrappeAccountLeaveDaysInput,
  FrappeAccountLeaveDaysOutput
> = {
  validateInput(value: unknown): asserts value is FrappeAccountLeaveDaysInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          leave_type: { title: 'Leave Type', type: 'string' },
          from: { title: 'From', type: 'string' },
          to: { title: 'To', type: 'string' },
          half_day_date: { title: 'Half Day Date', type: 'string' },
        },
        required: ['leave_type', 'from', 'to'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe_account_leave_days input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeAccountLeaveDaysOutput {
    assertSchema(
      value,
      {
        properties: { days: { title: 'Days', type: 'number' } },
        required: ['days'],
        title: 'LeaveDays',
        type: 'object',
      },
      'frappe_account_leave_days output',
    )
  },
}

export const operationFrappeAccountLeaveDaysOff: Validators<
  FrappeAccountLeaveDaysOffInput,
  FrappeAccountLeaveDaysOffOutput
> = {
  validateInput(value: unknown): asserts value is FrappeAccountLeaveDaysOffInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { year: { title: 'Year', type: 'string' } },
        required: ['year'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe_account_leave_days_off input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeAccountLeaveDaysOffOutput {
    assertSchema(
      value,
      {
        properties: {
          days_off: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            title: 'Days Off',
          },
        },
        required: ['days_off'],
        title: 'DaysOff',
        type: 'object',
      },
      'frappe_account_leave_days_off output',
    )
  },
}

export const operationFrappeAccountLeaveApply: Validators<
  FrappeAccountLeaveApplyInput,
  FrappeAccountLeaveApplyOutput
> = {
  validateInput(value: unknown): asserts value is FrappeAccountLeaveApplyInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          leave_type: { title: 'Leave Type', type: 'string' },
          from_date: { title: 'From Date', type: 'string' },
          to_date: { title: 'To Date', type: 'string' },
          half_day_date: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Half Day Date' },
          reason: { title: 'Reason', type: 'string' },
          approver: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Approver' },
        },
        required: ['leave_type', 'from_date', 'to_date', 'half_day_date', 'reason'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe_account_leave_apply input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeAccountLeaveApplyOutput {
    assertSchema(
      value,
      {
        properties: {
          name: { title: 'Name', type: 'string' },
          status: { title: 'Status', type: 'string' },
          url: { title: 'Url', type: 'string' },
        },
        required: ['name', 'status', 'url'],
        title: 'LeaveApplied',
        type: 'object',
      },
      'frappe_account_leave_apply output',
    )
  },
}

export const operationFrappeAccountLeaveAct: Validators<
  FrappeAccountLeaveActInput,
  FrappeAccountLeaveActOutput
> = {
  validateInput(value: unknown): asserts value is FrappeAccountLeaveActInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          name: { title: 'Name', type: 'string' },
          action: { enum: ['approve', 'cancel', 'delete'], title: 'Action', type: 'string' },
        },
        required: ['name', 'action'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe_account_leave_act input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeAccountLeaveActOutput {
    assertSchema(
      value,
      {
        properties: {
          name: { title: 'Name', type: 'string' },
          action: { enum: ['approve', 'cancel', 'delete'], title: 'Action', type: 'string' },
        },
        required: ['name', 'action'],
        title: 'LeaveActed',
        type: 'object',
      },
      'frappe_account_leave_act output',
    )
  },
}

export const operationCalendarGetCalendarEvents: Validators<
  CalendarGetCalendarEventsInput,
  CalendarGetCalendarEventsOutput
> = {
  validateInput(value: unknown): asserts value is CalendarGetCalendarEventsInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          from_date: { title: 'From Date', type: 'string' },
          to_date: { title: 'To Date', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
        },
        required: ['account', 'from_date', 'to_date', 'time_zone'],
        additionalProperties: false,
        $defs: {},
      },
      'calendar.get_calendar_events input',
    )
  },
  validateOutput(value: unknown): asserts value is CalendarGetCalendarEventsOutput {
    assertSchema(
      value,
      {
        $defs: {
          CalendarEvent: {
            properties: {
              name: { title: 'Name', type: 'string' },
              account: { title: 'Account', type: 'string' },
              id: { title: 'Id', type: 'string' },
              uid: { title: 'Uid', type: 'string' },
              title: { title: 'Title', type: 'string' },
              start: { title: 'Start', type: 'string' },
              duration: { title: 'Duration', type: 'string' },
              time_zone: { title: 'Time Zone', type: 'string' },
              status: { title: 'Status', type: 'string' },
              description: { title: 'Description', type: 'string' },
              show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
              recurrence_id: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Recurrence Id',
              },
              recurrence_rule: {
                anyOf: [
                  { type: 'string' },
                  { additionalProperties: true, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Recurrence Rule',
              },
              organizer: { title: 'Organizer', type: 'string' },
              calendars: {
                items: { $ref: '#/$defs/EventCalendar' },
                title: 'Calendars',
                type: 'array',
              },
              created: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Created' },
              draft: { enum: [0, 1], title: 'Draft', type: 'integer' },
              recurrence_id_time_zone: { title: 'Recurrence Id Time Zone', type: 'string' },
              privacy: { title: 'Privacy', type: 'string' },
              free_busy_status: { title: 'Free Busy Status', type: 'string' },
              locations: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Locations',
                type: 'array',
              },
              alerts: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Alerts',
                type: 'array',
              },
              use_default_alerts: { enum: [0, 1], title: 'Use Default Alerts', type: 'integer' },
              created_utc: { title: 'Created Utc', type: 'string' },
              updated_utc: { title: 'Updated Utc', type: 'string' },
              origin: { title: 'Origin', type: 'boolean' },
              may_invite_self: { enum: [0, 1], title: 'May Invite Self', type: 'integer' },
              may_invite_others: { enum: [0, 1], title: 'May Invite Others', type: 'integer' },
              hide_attendees: { enum: [0, 1], title: 'Hide Attendees', type: 'integer' },
              creation: { title: 'Creation', type: 'string' },
              modified: { title: 'Modified', type: 'string' },
              sequence: { title: 'Sequence', type: 'integer' },
              master_id: { title: 'Master Id', type: 'string' },
              master_start: { title: 'Master Start', type: 'string' },
              master_duration: { title: 'Master Duration', type: 'string' },
              links: { items: { $ref: '#/$defs/EventLink' }, title: 'Links', type: 'array' },
              participants: {
                items: { $ref: '#/$defs/Participant' },
                title: 'Participants',
                type: 'array',
              },
              conferencing: { anyOf: [{ $ref: '#/$defs/Conferencing' }, { type: 'null' }] },
              keywords: { items: { type: 'string' }, title: 'Keywords', type: 'array' },
            },
            required: [
              'name',
              'account',
              'id',
              'uid',
              'title',
              'start',
              'duration',
              'time_zone',
              'status',
              'description',
              'show_without_time',
              'recurrence_id',
              'recurrence_rule',
              'organizer',
              'calendars',
              'created',
              'draft',
              'recurrence_id_time_zone',
              'privacy',
              'free_busy_status',
              'locations',
              'alerts',
              'use_default_alerts',
              'created_utc',
              'updated_utc',
              'origin',
              'may_invite_self',
              'may_invite_others',
              'hide_attendees',
              'creation',
              'modified',
              'sequence',
              'links',
              'participants',
              'keywords',
            ],
            title: 'CalendarEvent',
            type: 'object',
          },
          Conferencing: {
            properties: {
              meeting_id: { title: 'Meeting Id', type: 'string' },
              url: { title: 'Url', type: 'string' },
            },
            required: ['meeting_id', 'url'],
            title: 'Conferencing',
            type: 'object',
          },
          EventCalendar: {
            properties: {
              calendar: { title: 'Calendar', type: 'string' },
              calendar_id: { title: 'Calendar Id', type: 'string' },
              calendar_name: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Calendar Name',
              },
              color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
            },
            required: ['calendar', 'calendar_id', 'calendar_name', 'color'],
            title: 'EventCalendar',
            type: 'object',
          },
          EventLink: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              href: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Href' },
              content_type: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Content Type',
              },
            },
            required: ['uid', 'href', 'content_type'],
            title: 'EventLink',
            type: 'object',
          },
          Participant: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              roles: { additionalProperties: { type: 'boolean' }, title: 'Roles', type: 'object' },
              kind: { title: 'Kind', type: 'string' },
              _name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Name' },
              email: { title: 'Email', type: 'string' },
              schedule_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Schedule Id' },
              send_to: {
                anyOf: [
                  { additionalProperties: { type: 'string' }, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Send To',
              },
              participation_status: { title: 'Participation Status', type: 'string' },
              expect_reply: { enum: [0, 1], title: 'Expect Reply', type: 'integer' },
              description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
              comment: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Comment' },
              schedule_agent: { title: 'Schedule Agent', type: 'string' },
              member_of: {
                additionalProperties: { type: 'boolean' },
                title: 'Member Of',
                type: 'object',
              },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: [
              'uid',
              'roles',
              'kind',
              '_name',
              'email',
              'schedule_id',
              'send_to',
              'participation_status',
              'expect_reply',
              'description',
              'comment',
              'schedule_agent',
              'member_of',
            ],
            title: 'Participant',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/CalendarEvent' },
        type: 'array',
      },
      'calendar.get_calendar_events output',
    )
  },
}

export const operationGetParticipantAvailability: Validators<
  GetParticipantAvailabilityInput,
  GetParticipantAvailabilityOutput
> = {
  validateInput(value: unknown): asserts value is GetParticipantAvailabilityInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          emails: { items: { type: 'string' }, title: 'Emails', type: 'array' },
          utc_start: { title: 'Utc Start', type: 'string' },
          utc_end: { title: 'Utc End', type: 'string' },
          uid: { title: 'Uid', type: 'string' },
        },
        required: ['account', 'emails', 'utc_start', 'utc_end'],
        additionalProperties: false,
        $defs: {},
      },
      'get_participant_availability input',
    )
  },
  validateOutput(value: unknown): asserts value is GetParticipantAvailabilityOutput {
    assertSchema(
      value,
      {
        $defs: {
          PersonAvailability: {
            properties: {
              email: { title: 'Email', type: 'string' },
              busy: { title: 'Busy', type: 'boolean' },
              away: { title: 'Away', type: 'boolean' },
            },
            required: ['email', 'busy', 'away'],
            title: 'PersonAvailability',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/PersonAvailability' },
        type: 'array',
      },
      'get_participant_availability output',
    )
  },
}

export const operationGetCalendarsWithShared: Validators<
  GetCalendarsWithSharedInput,
  GetCalendarsWithSharedOutput
> = {
  validateInput(value: unknown): asserts value is GetCalendarsWithSharedInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { account: { title: 'Account', type: 'string' } },
        required: ['account'],
        additionalProperties: false,
        $defs: {},
      },
      'get_calendars_with_shared input',
    )
  },
  validateOutput(value: unknown): asserts value is GetCalendarsWithSharedOutput {
    assertSchema(
      value,
      {
        $defs: {
          CalendarRow: {
            properties: {
              name: { title: 'Name', type: 'string' },
              account: { title: 'Account', type: 'string' },
              id: { title: 'Id', type: 'string' },
              _name: { title: 'Name', type: 'string' },
              color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
              default: { enum: [0, 1], type: 'integer', title: 'Default' },
              visible: { enum: [0, 1], title: 'Visible', type: 'integer' },
              may_write_all: { enum: [0, 1], title: 'May Write All', type: 'integer' },
              may_delete: { enum: [0, 1], title: 'May Delete', type: 'integer' },
              include_in_availability: {
                enum: ['All', 'Attending', 'None'],
                title: 'Include In Availability',
                type: 'string',
              },
            },
            required: [
              'name',
              'account',
              'id',
              '_name',
              'color',
              'default',
              'visible',
              'may_write_all',
              'may_delete',
              'include_in_availability',
            ],
            title: 'CalendarRow',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/CalendarRow' },
        type: 'array',
      },
      'get_calendars_with_shared output',
    )
  },
}

export const operationGetCalendarEventsWithShared: Validators<
  GetCalendarEventsWithSharedInput,
  GetCalendarEventsWithSharedOutput
> = {
  validateInput(value: unknown): asserts value is GetCalendarEventsWithSharedInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          from_date: { title: 'From Date', type: 'string' },
          to_date: { title: 'To Date', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
        },
        required: ['account', 'from_date', 'to_date', 'time_zone'],
        additionalProperties: false,
        $defs: {},
      },
      'get_calendar_events_with_shared input',
    )
  },
  validateOutput(value: unknown): asserts value is GetCalendarEventsWithSharedOutput {
    assertSchema(
      value,
      {
        $defs: {
          CalendarEvent: {
            properties: {
              name: { title: 'Name', type: 'string' },
              account: { title: 'Account', type: 'string' },
              id: { title: 'Id', type: 'string' },
              uid: { title: 'Uid', type: 'string' },
              title: { title: 'Title', type: 'string' },
              start: { title: 'Start', type: 'string' },
              duration: { title: 'Duration', type: 'string' },
              time_zone: { title: 'Time Zone', type: 'string' },
              status: { title: 'Status', type: 'string' },
              description: { title: 'Description', type: 'string' },
              show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
              recurrence_id: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Recurrence Id',
              },
              recurrence_rule: {
                anyOf: [
                  { type: 'string' },
                  { additionalProperties: true, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Recurrence Rule',
              },
              organizer: { title: 'Organizer', type: 'string' },
              calendars: {
                items: { $ref: '#/$defs/EventCalendar' },
                title: 'Calendars',
                type: 'array',
              },
              created: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Created' },
              draft: { enum: [0, 1], title: 'Draft', type: 'integer' },
              recurrence_id_time_zone: { title: 'Recurrence Id Time Zone', type: 'string' },
              privacy: { title: 'Privacy', type: 'string' },
              free_busy_status: { title: 'Free Busy Status', type: 'string' },
              locations: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Locations',
                type: 'array',
              },
              alerts: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Alerts',
                type: 'array',
              },
              use_default_alerts: { enum: [0, 1], title: 'Use Default Alerts', type: 'integer' },
              created_utc: { title: 'Created Utc', type: 'string' },
              updated_utc: { title: 'Updated Utc', type: 'string' },
              origin: { title: 'Origin', type: 'boolean' },
              may_invite_self: { enum: [0, 1], title: 'May Invite Self', type: 'integer' },
              may_invite_others: { enum: [0, 1], title: 'May Invite Others', type: 'integer' },
              hide_attendees: { enum: [0, 1], title: 'Hide Attendees', type: 'integer' },
              creation: { title: 'Creation', type: 'string' },
              modified: { title: 'Modified', type: 'string' },
              sequence: { title: 'Sequence', type: 'integer' },
              master_id: { title: 'Master Id', type: 'string' },
              master_start: { title: 'Master Start', type: 'string' },
              master_duration: { title: 'Master Duration', type: 'string' },
              links: { items: { $ref: '#/$defs/EventLink' }, title: 'Links', type: 'array' },
              participants: {
                items: { $ref: '#/$defs/Participant' },
                title: 'Participants',
                type: 'array',
              },
              conferencing: { anyOf: [{ $ref: '#/$defs/Conferencing' }, { type: 'null' }] },
              keywords: { items: { type: 'string' }, title: 'Keywords', type: 'array' },
            },
            required: [
              'name',
              'account',
              'id',
              'uid',
              'title',
              'start',
              'duration',
              'time_zone',
              'status',
              'description',
              'show_without_time',
              'recurrence_id',
              'recurrence_rule',
              'organizer',
              'calendars',
              'created',
              'draft',
              'recurrence_id_time_zone',
              'privacy',
              'free_busy_status',
              'locations',
              'alerts',
              'use_default_alerts',
              'created_utc',
              'updated_utc',
              'origin',
              'may_invite_self',
              'may_invite_others',
              'hide_attendees',
              'creation',
              'modified',
              'sequence',
              'links',
              'participants',
              'keywords',
            ],
            title: 'CalendarEvent',
            type: 'object',
          },
          Conferencing: {
            properties: {
              meeting_id: { title: 'Meeting Id', type: 'string' },
              url: { title: 'Url', type: 'string' },
            },
            required: ['meeting_id', 'url'],
            title: 'Conferencing',
            type: 'object',
          },
          EventCalendar: {
            properties: {
              calendar: { title: 'Calendar', type: 'string' },
              calendar_id: { title: 'Calendar Id', type: 'string' },
              calendar_name: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Calendar Name',
              },
              color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
            },
            required: ['calendar', 'calendar_id', 'calendar_name', 'color'],
            title: 'EventCalendar',
            type: 'object',
          },
          EventLink: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              href: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Href' },
              content_type: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Content Type',
              },
            },
            required: ['uid', 'href', 'content_type'],
            title: 'EventLink',
            type: 'object',
          },
          Participant: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              roles: { additionalProperties: { type: 'boolean' }, title: 'Roles', type: 'object' },
              kind: { title: 'Kind', type: 'string' },
              _name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Name' },
              email: { title: 'Email', type: 'string' },
              schedule_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Schedule Id' },
              send_to: {
                anyOf: [
                  { additionalProperties: { type: 'string' }, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Send To',
              },
              participation_status: { title: 'Participation Status', type: 'string' },
              expect_reply: { enum: [0, 1], title: 'Expect Reply', type: 'integer' },
              description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
              comment: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Comment' },
              schedule_agent: { title: 'Schedule Agent', type: 'string' },
              member_of: {
                additionalProperties: { type: 'boolean' },
                title: 'Member Of',
                type: 'object',
              },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: [
              'uid',
              'roles',
              'kind',
              '_name',
              'email',
              'schedule_id',
              'send_to',
              'participation_status',
              'expect_reply',
              'description',
              'comment',
              'schedule_agent',
              'member_of',
            ],
            title: 'Participant',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/CalendarEvent' },
        type: 'array',
      },
      'get_calendar_events_with_shared output',
    )
  },
}

export const operationGetCalendarEventDensityWithShared: Validators<
  GetCalendarEventDensityWithSharedInput,
  GetCalendarEventDensityWithSharedOutput
> = {
  validateInput(value: unknown): asserts value is GetCalendarEventDensityWithSharedInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          from_date: { title: 'From Date', type: 'string' },
          to_date: { title: 'To Date', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
        },
        required: ['account', 'from_date', 'to_date', 'time_zone'],
        additionalProperties: false,
        $defs: {},
      },
      'get_calendar_event_density_with_shared input',
    )
  },
  validateOutput(value: unknown): asserts value is GetCalendarEventDensityWithSharedOutput {
    assertSchema(
      value,
      {
        $defs: {
          DensityRow: {
            properties: {
              start: { title: 'Start', type: 'string' },
              duration: { title: 'Duration', type: 'string' },
              time_zone: { title: 'Time Zone', type: 'string' },
              show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
              calendars: { items: { type: 'string' }, title: 'Calendars', type: 'array' },
              is_declined: { title: 'Is Declined', type: 'boolean' },
            },
            required: [
              'start',
              'duration',
              'time_zone',
              'show_without_time',
              'calendars',
              'is_declined',
            ],
            title: 'DensityRow',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/DensityRow' },
        type: 'array',
      },
      'get_calendar_event_density_with_shared output',
    )
  },
}

export const operationSearchCalendarEventsWithShared: Validators<
  SearchCalendarEventsWithSharedInput,
  SearchCalendarEventsWithSharedOutput
> = {
  validateInput(value: unknown): asserts value is SearchCalendarEventsWithSharedInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          text: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Text' },
          limit: { default: 20, title: 'Limit', type: 'integer' },
          time_zone: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Time Zone',
          },
          filters: {
            anyOf: [{ additionalProperties: true, type: 'object' }, { type: 'null' }],
            default: null,
            title: 'Filters',
          },
        },
        required: ['account'],
        additionalProperties: false,
        $defs: {},
      },
      'search_calendar_events_with_shared input',
    )
  },
  validateOutput(value: unknown): asserts value is SearchCalendarEventsWithSharedOutput {
    assertSchema(
      value,
      {
        $defs: {
          CalendarEvent: {
            properties: {
              name: { title: 'Name', type: 'string' },
              account: { title: 'Account', type: 'string' },
              id: { title: 'Id', type: 'string' },
              uid: { title: 'Uid', type: 'string' },
              title: { title: 'Title', type: 'string' },
              start: { title: 'Start', type: 'string' },
              duration: { title: 'Duration', type: 'string' },
              time_zone: { title: 'Time Zone', type: 'string' },
              status: { title: 'Status', type: 'string' },
              description: { title: 'Description', type: 'string' },
              show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
              recurrence_id: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Recurrence Id',
              },
              recurrence_rule: {
                anyOf: [
                  { type: 'string' },
                  { additionalProperties: true, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Recurrence Rule',
              },
              organizer: { title: 'Organizer', type: 'string' },
              calendars: {
                items: { $ref: '#/$defs/EventCalendar' },
                title: 'Calendars',
                type: 'array',
              },
              created: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Created' },
              draft: { enum: [0, 1], title: 'Draft', type: 'integer' },
              recurrence_id_time_zone: { title: 'Recurrence Id Time Zone', type: 'string' },
              privacy: { title: 'Privacy', type: 'string' },
              free_busy_status: { title: 'Free Busy Status', type: 'string' },
              locations: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Locations',
                type: 'array',
              },
              alerts: {
                items: { additionalProperties: true, type: 'object' },
                title: 'Alerts',
                type: 'array',
              },
              use_default_alerts: { enum: [0, 1], title: 'Use Default Alerts', type: 'integer' },
              created_utc: { title: 'Created Utc', type: 'string' },
              updated_utc: { title: 'Updated Utc', type: 'string' },
              origin: { title: 'Origin', type: 'boolean' },
              may_invite_self: { enum: [0, 1], title: 'May Invite Self', type: 'integer' },
              may_invite_others: { enum: [0, 1], title: 'May Invite Others', type: 'integer' },
              hide_attendees: { enum: [0, 1], title: 'Hide Attendees', type: 'integer' },
              creation: { title: 'Creation', type: 'string' },
              modified: { title: 'Modified', type: 'string' },
              sequence: { title: 'Sequence', type: 'integer' },
              master_id: { title: 'Master Id', type: 'string' },
              master_start: { title: 'Master Start', type: 'string' },
              master_duration: { title: 'Master Duration', type: 'string' },
              links: { items: { $ref: '#/$defs/EventLink' }, title: 'Links', type: 'array' },
              participants: {
                items: { $ref: '#/$defs/Participant' },
                title: 'Participants',
                type: 'array',
              },
              conferencing: { anyOf: [{ $ref: '#/$defs/Conferencing' }, { type: 'null' }] },
              keywords: { items: { type: 'string' }, title: 'Keywords', type: 'array' },
            },
            required: [
              'name',
              'account',
              'id',
              'uid',
              'title',
              'start',
              'duration',
              'time_zone',
              'status',
              'description',
              'show_without_time',
              'recurrence_id',
              'recurrence_rule',
              'organizer',
              'calendars',
              'created',
              'draft',
              'recurrence_id_time_zone',
              'privacy',
              'free_busy_status',
              'locations',
              'alerts',
              'use_default_alerts',
              'created_utc',
              'updated_utc',
              'origin',
              'may_invite_self',
              'may_invite_others',
              'hide_attendees',
              'creation',
              'modified',
              'sequence',
              'links',
              'participants',
              'keywords',
            ],
            title: 'CalendarEvent',
            type: 'object',
          },
          Conferencing: {
            properties: {
              meeting_id: { title: 'Meeting Id', type: 'string' },
              url: { title: 'Url', type: 'string' },
            },
            required: ['meeting_id', 'url'],
            title: 'Conferencing',
            type: 'object',
          },
          EventCalendar: {
            properties: {
              calendar: { title: 'Calendar', type: 'string' },
              calendar_id: { title: 'Calendar Id', type: 'string' },
              calendar_name: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Calendar Name',
              },
              color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
            },
            required: ['calendar', 'calendar_id', 'calendar_name', 'color'],
            title: 'EventCalendar',
            type: 'object',
          },
          EventLink: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              href: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Href' },
              content_type: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Content Type',
              },
            },
            required: ['uid', 'href', 'content_type'],
            title: 'EventLink',
            type: 'object',
          },
          Participant: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              roles: { additionalProperties: { type: 'boolean' }, title: 'Roles', type: 'object' },
              kind: { title: 'Kind', type: 'string' },
              _name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Name' },
              email: { title: 'Email', type: 'string' },
              schedule_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Schedule Id' },
              send_to: {
                anyOf: [
                  { additionalProperties: { type: 'string' }, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Send To',
              },
              participation_status: { title: 'Participation Status', type: 'string' },
              expect_reply: { enum: [0, 1], title: 'Expect Reply', type: 'integer' },
              description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
              comment: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Comment' },
              schedule_agent: { title: 'Schedule Agent', type: 'string' },
              member_of: {
                additionalProperties: { type: 'boolean' },
                title: 'Member Of',
                type: 'object',
              },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: [
              'uid',
              'roles',
              'kind',
              '_name',
              'email',
              'schedule_id',
              'send_to',
              'participation_status',
              'expect_reply',
              'description',
              'comment',
              'schedule_agent',
              'member_of',
            ],
            title: 'Participant',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/CalendarEvent' },
        type: 'array',
      },
      'search_calendar_events_with_shared output',
    )
  },
}

export const operationCreateCalendar: Validators<CreateCalendarInput, CreateCalendarOutput> = {
  validateInput(value: unknown): asserts value is CreateCalendarInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          name: { title: 'Name', type: 'string' },
          color: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Color' },
        },
        required: ['account', 'name'],
        additionalProperties: false,
        $defs: {},
      },
      'create_calendar input',
    )
  },
  validateOutput(value: unknown): asserts value is CreateCalendarOutput {
    assertSchema(value, { type: 'string' }, 'create_calendar output')
  },
}

export const operationEditCalendar: Validators<EditCalendarInput, EditCalendarOutput> = {
  validateInput(value: unknown): asserts value is EditCalendarInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          id: { title: 'Id', type: 'string' },
          name: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Name' },
          color: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Color' },
          default: { type: 'boolean', default: false, title: 'Default' },
          visible: {
            anyOf: [{ type: 'boolean' }, { type: 'null' }],
            default: null,
            title: 'Visible',
          },
        },
        required: ['account', 'id'],
        additionalProperties: false,
        $defs: {},
      },
      'edit_calendar input',
    )
  },
  validateOutput(value: unknown): asserts value is EditCalendarOutput {
    assertSchema(value, { type: 'null' }, 'edit_calendar output')
  },
}

export const operationDeleteCalendar: Validators<DeleteCalendarInput, DeleteCalendarOutput> = {
  validateInput(value: unknown): asserts value is DeleteCalendarInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          id: { title: 'Id', type: 'string' },
        },
        required: ['account', 'id'],
        additionalProperties: false,
        $defs: {},
      },
      'delete_calendar input',
    )
  },
  validateOutput(value: unknown): asserts value is DeleteCalendarOutput {
    assertSchema(value, { type: 'null' }, 'delete_calendar output')
  },
}

export const operationAddCalendarEvent: Validators<AddCalendarEventInput, AddCalendarEventOutput> =
  {
    validateInput(value: unknown): asserts value is AddCalendarEventInput {
      assertSchema(
        value,
        {
          type: 'object',
          properties: {
            organizer: {
              anyOf: [{ type: 'string' }, { type: 'null' }],
              default: null,
              title: 'Organizer',
            },
            calendar_ids: {
              anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
              default: null,
              title: 'Calendar Ids',
            },
            status: { default: 'Confirmed', title: 'Status', type: 'string' },
            draft: { default: false, title: 'Draft', type: 'boolean' },
            title: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Title' },
            start: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Start' },
            duration: {
              anyOf: [{ type: 'string' }, { type: 'null' }],
              default: null,
              title: 'Duration',
            },
            time_zone: {
              anyOf: [{ type: 'string' }, { type: 'null' }],
              default: null,
              title: 'Time Zone',
            },
            recurrence_rule: {
              anyOf: [{ additionalProperties: true, type: 'object' }, { type: 'null' }],
              default: null,
              title: 'Recurrence Rule',
            },
            show_without_time: { default: false, title: 'Show Without Time', type: 'boolean' },
            privacy: {
              anyOf: [{ type: 'string' }, { type: 'null' }],
              default: null,
              title: 'Privacy',
            },
            free_busy_status: {
              anyOf: [{ type: 'string' }, { type: 'null' }],
              default: null,
              title: 'Free Busy Status',
            },
            description: {
              anyOf: [{ type: 'string' }, { type: 'null' }],
              default: null,
              title: 'Description',
            },
            locations: {
              anyOf: [
                { items: { additionalProperties: true, type: 'object' }, type: 'array' },
                { type: 'null' },
              ],
              default: null,
              title: 'Locations',
            },
            links: {
              anyOf: [
                { items: { additionalProperties: true, type: 'object' }, type: 'array' },
                { type: 'null' },
              ],
              default: null,
              title: 'Links',
            },
            participants: {
              anyOf: [
                { items: { additionalProperties: true, type: 'object' }, type: 'array' },
                { type: 'null' },
              ],
              default: null,
              title: 'Participants',
            },
            alerts: {
              anyOf: [
                { items: { additionalProperties: true, type: 'object' }, type: 'array' },
                { type: 'null' },
              ],
              default: null,
              title: 'Alerts',
            },
            use_default_alerts: { default: false, title: 'Use Default Alerts', type: 'boolean' },
            keywords: {
              anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
              default: null,
              title: 'Keywords',
            },
            account: { title: 'Account', type: 'string' },
            send_scheduling_messages: {
              default: false,
              title: 'Send Scheduling Messages',
              type: 'boolean',
            },
          },
          required: ['account'],
          additionalProperties: false,
          $defs: {},
        },
        'add_calendar_event input',
      )
    },
    validateOutput(value: unknown): asserts value is AddCalendarEventOutput {
      assertSchema(value, { type: 'string' }, 'add_calendar_event output')
    },
  }

export const operationUpdateCalendarEvent: Validators<
  UpdateCalendarEventInput,
  UpdateCalendarEventOutput
> = {
  validateInput(value: unknown): asserts value is UpdateCalendarEventInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          organizer: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Organizer',
          },
          calendar_ids: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            default: null,
            title: 'Calendar Ids',
          },
          status: { default: 'Confirmed', title: 'Status', type: 'string' },
          draft: { default: false, title: 'Draft', type: 'boolean' },
          title: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Title' },
          start: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Start' },
          duration: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Duration',
          },
          time_zone: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Time Zone',
          },
          recurrence_rule: {
            anyOf: [{ additionalProperties: true, type: 'object' }, { type: 'null' }],
            default: null,
            title: 'Recurrence Rule',
          },
          show_without_time: { default: false, title: 'Show Without Time', type: 'boolean' },
          privacy: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Privacy',
          },
          free_busy_status: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Free Busy Status',
          },
          description: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Description',
          },
          locations: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Locations',
          },
          links: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Links',
          },
          participants: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Participants',
          },
          alerts: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Alerts',
          },
          use_default_alerts: { default: false, title: 'Use Default Alerts', type: 'boolean' },
          keywords: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            default: null,
            title: 'Keywords',
          },
          account: { title: 'Account', type: 'string' },
          send_scheduling_messages: {
            default: false,
            title: 'Send Scheduling Messages',
            type: 'boolean',
          },
          id: { title: 'Id', type: 'string' },
          uid: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Uid' },
        },
        required: ['account', 'id'],
        additionalProperties: false,
        $defs: {},
      },
      'update_calendar_event input',
    )
  },
  validateOutput(value: unknown): asserts value is UpdateCalendarEventOutput {
    assertSchema(value, { type: 'null' }, 'update_calendar_event output')
  },
}

export const operationEditCalendarEvent: Validators<
  EditCalendarEventInput,
  EditCalendarEventOutput
> = {
  validateInput(value: unknown): asserts value is EditCalendarEventInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          organizer: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Organizer',
          },
          calendar_ids: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            default: null,
            title: 'Calendar Ids',
          },
          status: { default: 'Confirmed', title: 'Status', type: 'string' },
          draft: { default: false, title: 'Draft', type: 'boolean' },
          title: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Title' },
          start: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Start' },
          duration: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Duration',
          },
          time_zone: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Time Zone',
          },
          recurrence_rule: {
            anyOf: [{ additionalProperties: true, type: 'object' }, { type: 'null' }],
            default: null,
            title: 'Recurrence Rule',
          },
          show_without_time: { default: false, title: 'Show Without Time', type: 'boolean' },
          privacy: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Privacy',
          },
          free_busy_status: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Free Busy Status',
          },
          description: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Description',
          },
          locations: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Locations',
          },
          links: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Links',
          },
          participants: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Participants',
          },
          alerts: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Alerts',
          },
          use_default_alerts: { default: false, title: 'Use Default Alerts', type: 'boolean' },
          keywords: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            default: null,
            title: 'Keywords',
          },
          account: { title: 'Account', type: 'string' },
          send_scheduling_messages: {
            default: false,
            title: 'Send Scheduling Messages',
            type: 'boolean',
          },
          id: { title: 'Id', type: 'string' },
        },
        required: ['account', 'id'],
        additionalProperties: false,
        $defs: {},
      },
      'edit_calendar_event input',
    )
  },
  validateOutput(value: unknown): asserts value is EditCalendarEventOutput {
    assertSchema(value, { type: 'null' }, 'edit_calendar_event output')
  },
}

export const operationUpdateCalendarEventInstance: Validators<
  UpdateCalendarEventInstanceInput,
  UpdateCalendarEventInstanceOutput
> = {
  validateInput(value: unknown): asserts value is UpdateCalendarEventInstanceInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          master_id: { title: 'Master Id', type: 'string' },
          recurrence_id: { title: 'Recurrence Id', type: 'string' },
          patch: { additionalProperties: true, title: 'Patch', type: 'object' },
          send_scheduling_messages: {
            default: false,
            title: 'Send Scheduling Messages',
            type: 'boolean',
          },
        },
        required: ['account', 'master_id', 'recurrence_id', 'patch'],
        additionalProperties: false,
        $defs: {},
      },
      'update_calendar_event_instance input',
    )
  },
  validateOutput(value: unknown): asserts value is UpdateCalendarEventInstanceOutput {
    assertSchema(value, { type: 'null' }, 'update_calendar_event_instance output')
  },
}

export const operationDeleteCalendarEvents: Validators<
  DeleteCalendarEventsInput,
  DeleteCalendarEventsOutput
> = {
  validateInput(value: unknown): asserts value is DeleteCalendarEventsInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          ids: { items: { type: 'string' }, title: 'Ids', type: 'array' },
          send_scheduling_messages: {
            default: false,
            title: 'Send Scheduling Messages',
            type: 'boolean',
          },
        },
        required: ['account', 'ids'],
        additionalProperties: false,
        $defs: {},
      },
      'delete_calendar_events input',
    )
  },
  validateOutput(value: unknown): asserts value is DeleteCalendarEventsOutput {
    assertSchema(value, { type: 'null' }, 'delete_calendar_events output')
  },
}

export const operationDeleteCalendarEventInstance: Validators<
  DeleteCalendarEventInstanceInput,
  DeleteCalendarEventInstanceOutput
> = {
  validateInput(value: unknown): asserts value is DeleteCalendarEventInstanceInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          master_id: { title: 'Master Id', type: 'string' },
          recurrence_id: { title: 'Recurrence Id', type: 'string' },
          send_scheduling_messages: {
            default: false,
            title: 'Send Scheduling Messages',
            type: 'boolean',
          },
        },
        required: ['account', 'master_id', 'recurrence_id'],
        additionalProperties: false,
        $defs: {},
      },
      'delete_calendar_event_instance input',
    )
  },
  validateOutput(value: unknown): asserts value is DeleteCalendarEventInstanceOutput {
    assertSchema(value, { type: 'null' }, 'delete_calendar_event_instance output')
  },
}

export const operationSplitCalendarEventSeries: Validators<
  SplitCalendarEventSeriesInput,
  SplitCalendarEventSeriesOutput
> = {
  validateInput(value: unknown): asserts value is SplitCalendarEventSeriesInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          organizer: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Organizer',
          },
          calendar_ids: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            default: null,
            title: 'Calendar Ids',
          },
          status: { default: 'Confirmed', title: 'Status', type: 'string' },
          draft: { default: false, title: 'Draft', type: 'boolean' },
          title: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Title' },
          start: { anyOf: [{ type: 'string' }, { type: 'null' }], default: null, title: 'Start' },
          duration: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Duration',
          },
          time_zone: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Time Zone',
          },
          recurrence_rule: {
            anyOf: [{ additionalProperties: true, type: 'object' }, { type: 'null' }],
            default: null,
            title: 'Recurrence Rule',
          },
          show_without_time: { default: false, title: 'Show Without Time', type: 'boolean' },
          privacy: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Privacy',
          },
          free_busy_status: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Free Busy Status',
          },
          description: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            default: null,
            title: 'Description',
          },
          locations: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Locations',
          },
          links: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Links',
          },
          participants: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Participants',
          },
          alerts: {
            anyOf: [
              { items: { additionalProperties: true, type: 'object' }, type: 'array' },
              { type: 'null' },
            ],
            default: null,
            title: 'Alerts',
          },
          use_default_alerts: { default: false, title: 'Use Default Alerts', type: 'boolean' },
          keywords: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            default: null,
            title: 'Keywords',
          },
          account: { title: 'Account', type: 'string' },
          send_scheduling_messages: {
            default: false,
            title: 'Send Scheduling Messages',
            type: 'boolean',
          },
          master_id: { title: 'Master Id', type: 'string' },
          recurrence_id: { title: 'Recurrence Id', type: 'string' },
        },
        required: ['account', 'master_id', 'recurrence_id'],
        additionalProperties: false,
        $defs: {},
      },
      'split_calendar_event_series input',
    )
  },
  validateOutput(value: unknown): asserts value is SplitCalendarEventSeriesOutput {
    assertSchema(value, { type: 'string' }, 'split_calendar_event_series output')
  },
}

export const operationDeleteCalendarEventSeriesFrom: Validators<
  DeleteCalendarEventSeriesFromInput,
  DeleteCalendarEventSeriesFromOutput
> = {
  validateInput(value: unknown): asserts value is DeleteCalendarEventSeriesFromInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          master_id: { title: 'Master Id', type: 'string' },
          recurrence_id: { title: 'Recurrence Id', type: 'string' },
          send_scheduling_messages: {
            default: false,
            title: 'Send Scheduling Messages',
            type: 'boolean',
          },
        },
        required: ['account', 'master_id', 'recurrence_id'],
        additionalProperties: false,
        $defs: {},
      },
      'delete_calendar_event_series_from input',
    )
  },
  validateOutput(value: unknown): asserts value is DeleteCalendarEventSeriesFromOutput {
    assertSchema(value, { type: 'null' }, 'delete_calendar_event_series_from output')
  },
}

export const operationRsvpCalendarEvent: Validators<
  RsvpCalendarEventInput,
  RsvpCalendarEventOutput
> = {
  validateInput(value: unknown): asserts value is RsvpCalendarEventInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          id: { title: 'Id', type: 'string' },
          response: { title: 'Response', type: 'string' },
          recurrence_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Recurrence Id' },
        },
        required: ['account', 'id', 'response'],
        additionalProperties: false,
        $defs: {},
      },
      'rsvp_calendar_event input',
    )
  },
  validateOutput(value: unknown): asserts value is RsvpCalendarEventOutput {
    assertSchema(value, { type: 'null' }, 'rsvp_calendar_event output')
  },
}

export const operationGetInviteDetails: Validators<GetInviteDetailsInput, GetInviteDetailsOutput> =
  {
    validateInput(value: unknown): asserts value is GetInviteDetailsInput {
      assertSchema(
        value,
        {
          type: 'object',
          properties: {
            account: { title: 'Account', type: 'string' },
            blob_id: { title: 'Blob Id', type: 'string' },
          },
          required: ['account', 'blob_id'],
          additionalProperties: false,
          $defs: {},
        },
        'get_invite_details input',
      )
    },
    validateOutput(value: unknown): asserts value is GetInviteDetailsOutput {
      assertSchema(
        value,
        {
          $defs: {
            CalendarEvent: {
              properties: {
                name: { title: 'Name', type: 'string' },
                account: { title: 'Account', type: 'string' },
                id: { title: 'Id', type: 'string' },
                uid: { title: 'Uid', type: 'string' },
                title: { title: 'Title', type: 'string' },
                start: { title: 'Start', type: 'string' },
                duration: { title: 'Duration', type: 'string' },
                time_zone: { title: 'Time Zone', type: 'string' },
                status: { title: 'Status', type: 'string' },
                description: { title: 'Description', type: 'string' },
                show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
                recurrence_id: {
                  anyOf: [{ type: 'string' }, { type: 'null' }],
                  title: 'Recurrence Id',
                },
                recurrence_rule: {
                  anyOf: [
                    { type: 'string' },
                    { additionalProperties: true, type: 'object' },
                    { type: 'null' },
                  ],
                  title: 'Recurrence Rule',
                },
                organizer: { title: 'Organizer', type: 'string' },
                calendars: {
                  items: { $ref: '#/$defs/EventCalendar' },
                  title: 'Calendars',
                  type: 'array',
                },
                created: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Created' },
                draft: { enum: [0, 1], title: 'Draft', type: 'integer' },
                recurrence_id_time_zone: { title: 'Recurrence Id Time Zone', type: 'string' },
                privacy: { title: 'Privacy', type: 'string' },
                free_busy_status: { title: 'Free Busy Status', type: 'string' },
                locations: {
                  items: { additionalProperties: true, type: 'object' },
                  title: 'Locations',
                  type: 'array',
                },
                alerts: {
                  items: { additionalProperties: true, type: 'object' },
                  title: 'Alerts',
                  type: 'array',
                },
                use_default_alerts: { enum: [0, 1], title: 'Use Default Alerts', type: 'integer' },
                created_utc: { title: 'Created Utc', type: 'string' },
                updated_utc: { title: 'Updated Utc', type: 'string' },
                origin: { title: 'Origin', type: 'boolean' },
                may_invite_self: { enum: [0, 1], title: 'May Invite Self', type: 'integer' },
                may_invite_others: { enum: [0, 1], title: 'May Invite Others', type: 'integer' },
                hide_attendees: { enum: [0, 1], title: 'Hide Attendees', type: 'integer' },
                creation: { title: 'Creation', type: 'string' },
                modified: { title: 'Modified', type: 'string' },
                sequence: { title: 'Sequence', type: 'integer' },
                master_id: { title: 'Master Id', type: 'string' },
                master_start: { title: 'Master Start', type: 'string' },
                master_duration: { title: 'Master Duration', type: 'string' },
                links: { items: { $ref: '#/$defs/EventLink' }, title: 'Links', type: 'array' },
                participants: {
                  items: { $ref: '#/$defs/Participant' },
                  title: 'Participants',
                  type: 'array',
                },
                conferencing: { anyOf: [{ $ref: '#/$defs/Conferencing' }, { type: 'null' }] },
                keywords: { items: { type: 'string' }, title: 'Keywords', type: 'array' },
              },
              required: [
                'name',
                'account',
                'id',
                'uid',
                'title',
                'start',
                'duration',
                'time_zone',
                'status',
                'description',
                'show_without_time',
                'recurrence_id',
                'recurrence_rule',
                'organizer',
                'calendars',
                'created',
                'draft',
                'recurrence_id_time_zone',
                'privacy',
                'free_busy_status',
                'locations',
                'alerts',
                'use_default_alerts',
                'created_utc',
                'updated_utc',
                'origin',
                'may_invite_self',
                'may_invite_others',
                'hide_attendees',
                'creation',
                'modified',
                'sequence',
                'links',
                'participants',
                'keywords',
              ],
              title: 'CalendarEvent',
              type: 'object',
            },
            Conferencing: {
              properties: {
                meeting_id: { title: 'Meeting Id', type: 'string' },
                url: { title: 'Url', type: 'string' },
              },
              required: ['meeting_id', 'url'],
              title: 'Conferencing',
              type: 'object',
            },
            EventCalendar: {
              properties: {
                calendar: { title: 'Calendar', type: 'string' },
                calendar_id: { title: 'Calendar Id', type: 'string' },
                calendar_name: {
                  anyOf: [{ type: 'string' }, { type: 'null' }],
                  title: 'Calendar Name',
                },
                color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
              },
              required: ['calendar', 'calendar_id', 'calendar_name', 'color'],
              title: 'EventCalendar',
              type: 'object',
            },
            EventLink: {
              properties: {
                uid: { title: 'Uid', type: 'string' },
                href: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Href' },
                content_type: {
                  anyOf: [{ type: 'string' }, { type: 'null' }],
                  title: 'Content Type',
                },
              },
              required: ['uid', 'href', 'content_type'],
              title: 'EventLink',
              type: 'object',
            },
            InviteDetails: {
              properties: {
                uid: { title: 'Uid', type: 'string' },
                method: { title: 'Method', type: 'string' },
                exists: { title: 'Exists', type: 'boolean' },
                event: { $ref: '#/$defs/CalendarEvent' },
                participant: { anyOf: [{ $ref: '#/$defs/ViewerParticipant' }, { type: 'null' }] },
              },
              required: ['uid', 'method', 'exists', 'event', 'participant'],
              title: 'InviteDetails',
              type: 'object',
            },
            Participant: {
              properties: {
                uid: { title: 'Uid', type: 'string' },
                roles: {
                  additionalProperties: { type: 'boolean' },
                  title: 'Roles',
                  type: 'object',
                },
                kind: { title: 'Kind', type: 'string' },
                _name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Name' },
                email: { title: 'Email', type: 'string' },
                schedule_id: {
                  anyOf: [{ type: 'string' }, { type: 'null' }],
                  title: 'Schedule Id',
                },
                send_to: {
                  anyOf: [
                    { additionalProperties: { type: 'string' }, type: 'object' },
                    { type: 'null' },
                  ],
                  title: 'Send To',
                },
                participation_status: { title: 'Participation Status', type: 'string' },
                expect_reply: { enum: [0, 1], title: 'Expect Reply', type: 'integer' },
                description: {
                  anyOf: [{ type: 'string' }, { type: 'null' }],
                  title: 'Description',
                },
                comment: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Comment' },
                schedule_agent: { title: 'Schedule Agent', type: 'string' },
                member_of: {
                  additionalProperties: { type: 'boolean' },
                  title: 'Member Of',
                  type: 'object',
                },
                user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
              },
              required: [
                'uid',
                'roles',
                'kind',
                '_name',
                'email',
                'schedule_id',
                'send_to',
                'participation_status',
                'expect_reply',
                'description',
                'comment',
                'schedule_agent',
                'member_of',
              ],
              title: 'Participant',
              type: 'object',
            },
            ViewerParticipant: {
              properties: {
                uid: { title: 'Uid', type: 'string' },
                email: { title: 'Email', type: 'string' },
                status: { title: 'Status', type: 'string' },
              },
              required: ['uid', 'email', 'status'],
              title: 'ViewerParticipant',
              type: 'object',
            },
          },
          anyOf: [{ $ref: '#/$defs/InviteDetails' }, { type: 'null' }],
        },
        'get_invite_details output',
      )
    },
  }

export const operationAddInviteToCalendar: Validators<
  AddInviteToCalendarInput,
  AddInviteToCalendarOutput
> = {
  validateInput(value: unknown): asserts value is AddInviteToCalendarInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          blob_id: { title: 'Blob Id', type: 'string' },
        },
        required: ['account', 'blob_id'],
        additionalProperties: false,
        $defs: {},
      },
      'add_invite_to_calendar input',
    )
  },
  validateOutput(value: unknown): asserts value is AddInviteToCalendarOutput {
    assertSchema(
      value,
      {
        $defs: {
          Conferencing: {
            properties: {
              meeting_id: { title: 'Meeting Id', type: 'string' },
              url: { title: 'Url', type: 'string' },
            },
            required: ['meeting_id', 'url'],
            title: 'Conferencing',
            type: 'object',
          },
          EventCalendar: {
            properties: {
              calendar: { title: 'Calendar', type: 'string' },
              calendar_id: { title: 'Calendar Id', type: 'string' },
              calendar_name: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Calendar Name',
              },
              color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
            },
            required: ['calendar', 'calendar_id', 'calendar_name', 'color'],
            title: 'EventCalendar',
            type: 'object',
          },
          EventLink: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              href: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Href' },
              content_type: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Content Type',
              },
            },
            required: ['uid', 'href', 'content_type'],
            title: 'EventLink',
            type: 'object',
          },
          Participant: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              roles: { additionalProperties: { type: 'boolean' }, title: 'Roles', type: 'object' },
              kind: { title: 'Kind', type: 'string' },
              _name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Name' },
              email: { title: 'Email', type: 'string' },
              schedule_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Schedule Id' },
              send_to: {
                anyOf: [
                  { additionalProperties: { type: 'string' }, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Send To',
              },
              participation_status: { title: 'Participation Status', type: 'string' },
              expect_reply: { enum: [0, 1], title: 'Expect Reply', type: 'integer' },
              description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
              comment: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Comment' },
              schedule_agent: { title: 'Schedule Agent', type: 'string' },
              member_of: {
                additionalProperties: { type: 'boolean' },
                title: 'Member Of',
                type: 'object',
              },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: [
              'uid',
              'roles',
              'kind',
              '_name',
              'email',
              'schedule_id',
              'send_to',
              'participation_status',
              'expect_reply',
              'description',
              'comment',
              'schedule_agent',
              'member_of',
            ],
            title: 'Participant',
            type: 'object',
          },
        },
        properties: {
          name: { title: 'Name', type: 'string' },
          account: { title: 'Account', type: 'string' },
          id: { title: 'Id', type: 'string' },
          uid: { title: 'Uid', type: 'string' },
          title: { title: 'Title', type: 'string' },
          start: { title: 'Start', type: 'string' },
          duration: { title: 'Duration', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
          status: { title: 'Status', type: 'string' },
          description: { title: 'Description', type: 'string' },
          show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
          recurrence_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Recurrence Id' },
          recurrence_rule: {
            anyOf: [
              { type: 'string' },
              { additionalProperties: true, type: 'object' },
              { type: 'null' },
            ],
            title: 'Recurrence Rule',
          },
          organizer: { title: 'Organizer', type: 'string' },
          calendars: {
            items: { $ref: '#/$defs/EventCalendar' },
            title: 'Calendars',
            type: 'array',
          },
          created: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Created' },
          draft: { enum: [0, 1], title: 'Draft', type: 'integer' },
          recurrence_id_time_zone: { title: 'Recurrence Id Time Zone', type: 'string' },
          privacy: { title: 'Privacy', type: 'string' },
          free_busy_status: { title: 'Free Busy Status', type: 'string' },
          locations: {
            items: { additionalProperties: true, type: 'object' },
            title: 'Locations',
            type: 'array',
          },
          alerts: {
            items: { additionalProperties: true, type: 'object' },
            title: 'Alerts',
            type: 'array',
          },
          use_default_alerts: { enum: [0, 1], title: 'Use Default Alerts', type: 'integer' },
          created_utc: { title: 'Created Utc', type: 'string' },
          updated_utc: { title: 'Updated Utc', type: 'string' },
          origin: { title: 'Origin', type: 'boolean' },
          may_invite_self: { enum: [0, 1], title: 'May Invite Self', type: 'integer' },
          may_invite_others: { enum: [0, 1], title: 'May Invite Others', type: 'integer' },
          hide_attendees: { enum: [0, 1], title: 'Hide Attendees', type: 'integer' },
          creation: { title: 'Creation', type: 'string' },
          modified: { title: 'Modified', type: 'string' },
          sequence: { title: 'Sequence', type: 'integer' },
          master_id: { title: 'Master Id', type: 'string' },
          master_start: { title: 'Master Start', type: 'string' },
          master_duration: { title: 'Master Duration', type: 'string' },
          links: { items: { $ref: '#/$defs/EventLink' }, title: 'Links', type: 'array' },
          participants: {
            items: { $ref: '#/$defs/Participant' },
            title: 'Participants',
            type: 'array',
          },
          conferencing: { anyOf: [{ $ref: '#/$defs/Conferencing' }, { type: 'null' }] },
          keywords: { items: { type: 'string' }, title: 'Keywords', type: 'array' },
        },
        required: [
          'name',
          'account',
          'id',
          'uid',
          'title',
          'start',
          'duration',
          'time_zone',
          'status',
          'description',
          'show_without_time',
          'recurrence_id',
          'recurrence_rule',
          'organizer',
          'calendars',
          'created',
          'draft',
          'recurrence_id_time_zone',
          'privacy',
          'free_busy_status',
          'locations',
          'alerts',
          'use_default_alerts',
          'created_utc',
          'updated_utc',
          'origin',
          'may_invite_self',
          'may_invite_others',
          'hide_attendees',
          'creation',
          'modified',
          'sequence',
          'links',
          'participants',
          'keywords',
        ],
        title: 'CalendarEvent',
        type: 'object',
      },
      'add_invite_to_calendar output',
    )
  },
}

export const operationRsvpToInvite: Validators<RsvpToInviteInput, RsvpToInviteOutput> = {
  validateInput(value: unknown): asserts value is RsvpToInviteInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          account: { title: 'Account', type: 'string' },
          blob_id: { title: 'Blob Id', type: 'string' },
          response: {
            enum: ['accepted', 'tentative', 'declined'],
            title: 'Response',
            type: 'string',
          },
        },
        required: ['account', 'blob_id', 'response'],
        additionalProperties: false,
        $defs: {},
      },
      'rsvp_to_invite input',
    )
  },
  validateOutput(value: unknown): asserts value is RsvpToInviteOutput {
    assertSchema(
      value,
      {
        $defs: {
          Conferencing: {
            properties: {
              meeting_id: { title: 'Meeting Id', type: 'string' },
              url: { title: 'Url', type: 'string' },
            },
            required: ['meeting_id', 'url'],
            title: 'Conferencing',
            type: 'object',
          },
          EventCalendar: {
            properties: {
              calendar: { title: 'Calendar', type: 'string' },
              calendar_id: { title: 'Calendar Id', type: 'string' },
              calendar_name: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Calendar Name',
              },
              color: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Color' },
            },
            required: ['calendar', 'calendar_id', 'calendar_name', 'color'],
            title: 'EventCalendar',
            type: 'object',
          },
          EventLink: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              href: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Href' },
              content_type: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Content Type',
              },
            },
            required: ['uid', 'href', 'content_type'],
            title: 'EventLink',
            type: 'object',
          },
          Participant: {
            properties: {
              uid: { title: 'Uid', type: 'string' },
              roles: { additionalProperties: { type: 'boolean' }, title: 'Roles', type: 'object' },
              kind: { title: 'Kind', type: 'string' },
              _name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Name' },
              email: { title: 'Email', type: 'string' },
              schedule_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Schedule Id' },
              send_to: {
                anyOf: [
                  { additionalProperties: { type: 'string' }, type: 'object' },
                  { type: 'null' },
                ],
                title: 'Send To',
              },
              participation_status: { title: 'Participation Status', type: 'string' },
              expect_reply: { enum: [0, 1], title: 'Expect Reply', type: 'integer' },
              description: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Description' },
              comment: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Comment' },
              schedule_agent: { title: 'Schedule Agent', type: 'string' },
              member_of: {
                additionalProperties: { type: 'boolean' },
                title: 'Member Of',
                type: 'object',
              },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
            },
            required: [
              'uid',
              'roles',
              'kind',
              '_name',
              'email',
              'schedule_id',
              'send_to',
              'participation_status',
              'expect_reply',
              'description',
              'comment',
              'schedule_agent',
              'member_of',
            ],
            title: 'Participant',
            type: 'object',
          },
        },
        properties: {
          name: { title: 'Name', type: 'string' },
          account: { title: 'Account', type: 'string' },
          id: { title: 'Id', type: 'string' },
          uid: { title: 'Uid', type: 'string' },
          title: { title: 'Title', type: 'string' },
          start: { title: 'Start', type: 'string' },
          duration: { title: 'Duration', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
          status: { title: 'Status', type: 'string' },
          description: { title: 'Description', type: 'string' },
          show_without_time: { enum: [0, 1], title: 'Show Without Time', type: 'integer' },
          recurrence_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Recurrence Id' },
          recurrence_rule: {
            anyOf: [
              { type: 'string' },
              { additionalProperties: true, type: 'object' },
              { type: 'null' },
            ],
            title: 'Recurrence Rule',
          },
          organizer: { title: 'Organizer', type: 'string' },
          calendars: {
            items: { $ref: '#/$defs/EventCalendar' },
            title: 'Calendars',
            type: 'array',
          },
          created: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Created' },
          draft: { enum: [0, 1], title: 'Draft', type: 'integer' },
          recurrence_id_time_zone: { title: 'Recurrence Id Time Zone', type: 'string' },
          privacy: { title: 'Privacy', type: 'string' },
          free_busy_status: { title: 'Free Busy Status', type: 'string' },
          locations: {
            items: { additionalProperties: true, type: 'object' },
            title: 'Locations',
            type: 'array',
          },
          alerts: {
            items: { additionalProperties: true, type: 'object' },
            title: 'Alerts',
            type: 'array',
          },
          use_default_alerts: { enum: [0, 1], title: 'Use Default Alerts', type: 'integer' },
          created_utc: { title: 'Created Utc', type: 'string' },
          updated_utc: { title: 'Updated Utc', type: 'string' },
          origin: { title: 'Origin', type: 'boolean' },
          may_invite_self: { enum: [0, 1], title: 'May Invite Self', type: 'integer' },
          may_invite_others: { enum: [0, 1], title: 'May Invite Others', type: 'integer' },
          hide_attendees: { enum: [0, 1], title: 'Hide Attendees', type: 'integer' },
          creation: { title: 'Creation', type: 'string' },
          modified: { title: 'Modified', type: 'string' },
          sequence: { title: 'Sequence', type: 'integer' },
          master_id: { title: 'Master Id', type: 'string' },
          master_start: { title: 'Master Start', type: 'string' },
          master_duration: { title: 'Master Duration', type: 'string' },
          links: { items: { $ref: '#/$defs/EventLink' }, title: 'Links', type: 'array' },
          participants: {
            items: { $ref: '#/$defs/Participant' },
            title: 'Participants',
            type: 'array',
          },
          conferencing: { anyOf: [{ $ref: '#/$defs/Conferencing' }, { type: 'null' }] },
          keywords: { items: { type: 'string' }, title: 'Keywords', type: 'array' },
        },
        required: [
          'name',
          'account',
          'id',
          'uid',
          'title',
          'start',
          'duration',
          'time_zone',
          'status',
          'description',
          'show_without_time',
          'recurrence_id',
          'recurrence_rule',
          'organizer',
          'calendars',
          'created',
          'draft',
          'recurrence_id_time_zone',
          'privacy',
          'free_busy_status',
          'locations',
          'alerts',
          'use_default_alerts',
          'created_utc',
          'updated_utc',
          'origin',
          'may_invite_self',
          'may_invite_others',
          'hide_attendees',
          'creation',
          'modified',
          'sequence',
          'links',
          'participants',
          'keywords',
        ],
        title: 'CalendarEvent',
        type: 'object',
      },
      'rsvp_to_invite output',
    )
  },
}
