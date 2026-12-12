import type { RecurrenceRule } from '@/apps/calendar/utils/format'
import type { NewEventDraft } from '@/apps/calendar/utils/newEventDraft'

export type Kind = 'event' | 'time-off' | 'leave'

export interface DatesFirstStart {
  day: Date
  time?: string | null
  allDay?: boolean
  kind: 'event' | 'time-off'
  draft?: NewEventDraft
}

export interface When {
  isAllDay: boolean
  startTime: string
  endTime: string
  recurrence_rule: RecurrenceRule | { frequency?: never }
}
