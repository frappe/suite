import type { CalendarEvent, LeaveActions } from '@/apps/calendar/client/generated'

interface DocType {
  name: string
  creation: string
  modified: string
  owner: string
  modified_by: string
}

export interface ParticipantIdentity extends DocType {
  id?: string
  _name?: string
  email: string
  default: 0 | 1
  account: string
}

export interface UserAccount extends DocType {
  user: string
  _name: string
  is_personal: 0 | 1
  is_read_only: 0 | 1
  id: string
  capabilities?: Record<string, unknown>
}

export type DisplayParticipant = {
  email: string
  _name?: string | null
  user_image?: string | null
  participation_status?: string
  isOrganizer?: boolean
  isNew?: boolean
  expect_reply?: boolean | 0 | 1
}

export interface UpcomingEventItem {
  id: string
  recurrence_id?: string | null
  title?: string
  start: string
  duration?: string | null
  show_without_time?: boolean | 0 | 1
  calendars?: Array<{ color?: string | null }>
}

export interface CalendarEventItem extends Omit<
  CalendarEvent,
  'locations' | 'alerts' | 'recurrence_id'
> {
  recurrence_id?: string | null
  locations?: Array<{ uid?: string; _name?: string; [key: string]: unknown }>
  alerts?: Array<{ type?: string; when?: string; offset?: string; [key: string]: unknown }>
  event_id?: string
  color?: string
  isDraft?: boolean
  isAllDay?: boolean
  isFullDay?: boolean
  isDeclined?: boolean
  isUnanswered?: boolean
  fromDate?: string
  toDate?: string
  fromTime?: string
  toTime?: string
  actualTitle?: string
  role?: string
  venue?: string
  participant?: string
  may_act?: LeaveActions
  approver?: string
}
