import type { RecurrenceRule } from '@/apps/calendar/utils/format'
import type { NewEventDraft } from '@/apps/calendar/utils/newEventDraft'

/** What the picked days are for, as the Dates first form offers it. */
export type Kind = 'event' | 'time-off' | 'leave'

/** Where the form opens: the day picked to start with, a time when a slot was picked, and the kind. */
export interface DatesFirstStart {
  day: Date
  time?: string | null
  allDay?: boolean
  kind: 'event' | 'time-off'
  /** What a new event starts with, when it is made from somewhere else, such as a mail. */
  draft?: NewEventDraft
}

/** When on the picked days: all day or between two times, and how it repeats. */
export interface When {
  isAllDay: boolean
  startTime: string
  endTime: string
  recurrence_rule: RecurrenceRule | { frequency?: never }
}
