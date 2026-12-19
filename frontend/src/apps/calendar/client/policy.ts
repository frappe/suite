import { eventReaders } from '@/apps/calendar/client/eventReaders'
import {
  optimisticCalendarReads,
  optimisticEventReads,
} from '@/apps/calendar/client/optimisticReads'
import type { Effects, OwnerRegistration } from '@/platform/server-state'

const bookingPageReaders = [
  'booking_pages_list',
  'booking_page_get',
  'booking_page_slots',
  'booking_page_bookings',
]
const bookingReaders = ['booking_get', 'booking_slots']
const effects = new Map<string, Effects>(
  Object.entries({
    add_invite_to_calendar: { invalidates: [...eventReaders, 'get_invite_details'] },
    rsvp_to_invite: { invalidates: [...eventReaders, 'get_invite_details'] },
    create_calendar: { invalidates: ['get_calendars_with_shared'] },
    edit_calendar: {
      invalidates: ['get_calendars_with_shared', ...eventReaders],
      optimisticReads: optimisticCalendarReads.edit_calendar,
    },
    delete_calendar: { invalidates: ['get_calendars_with_shared', ...eventReaders] },
    rsvp_calendar_event: { invalidates: [...eventReaders, 'get_invite_details'] },
    add_calendar_event: { invalidates: eventReaders },
    update_calendar_event: {
      invalidates: eventReaders,
      optimisticReads: optimisticEventReads.update_calendar_event,
    },
    edit_calendar_event: { invalidates: eventReaders },
    update_calendar_event_instance: {
      invalidates: eventReaders,
      optimisticReads: optimisticEventReads.update_calendar_event_instance,
    },
    delete_calendar_events: {
      invalidates: eventReaders,
      optimisticReads: optimisticEventReads.delete_calendar_events,
    },
    delete_calendar_event_instance: {
      invalidates: eventReaders,
      optimisticReads: optimisticEventReads.delete_calendar_event_instance,
    },
    split_calendar_event_series: { invalidates: eventReaders },
    delete_calendar_event_series_from: { invalidates: eventReaders },
    booking_page_create: { invalidates: bookingPageReaders },
    booking_page_patch: { invalidates: bookingPageReaders },
    booking_page_delete: { invalidates: bookingPageReaders },
    booking_page_booking_cancel: { invalidates: ['booking_page_bookings', 'booked_event_get'] },
    booking_page_code: { invalidates: [] },
    booking_page_book: { invalidates: ['booking_page_slots'] },
    booking_move: { invalidates: bookingReaders },
    booking_cancel: { invalidates: ['booking_slots'] },
    frappe_account_leave_apply: {
      invalidates: [
        'frappe_account_events',
        'frappe_account_leave_form',
        'frappe_account_leave_days',
      ],
    },
    frappe_account_leave_act: {
      invalidates: ['frappe_account_events', 'frappe_account_leave_form'],
    },
  }),
)
export const registration: OwnerRegistration = {
  policy(reference) {
    if (reference.kind === 'query')
      return { persistCache: reference.id === 'calendar.get_calendar_events' }
    const effect = effects.get(reference.id)
    if (!effect) throw new TypeError(`Missing Calendar effects: ${reference.id}`)
    return { effects: effect }
  },
}
