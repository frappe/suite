import { computed, ref, shallowRef } from 'vue'

import type { Kind } from '@/apps/calendar/components/DatesFirst/kinds'
import dayjs from '@/apps/calendar/utils/dayjs'
import { DEFAULT_DURATION_MINUTES } from '@/apps/calendar/utils/eventWrite'
import { defaultStartTime, type NewEventDraft } from '@/apps/calendar/utils/newEventDraft'
import { endAfter } from '@/apps/calendar/utils/scheduleTime'
import { translate as __ } from '@/platform/translation'

export const QUICK_ROW_ID = 'quick-create'
export const QUICK_HELD_ID = 'quick-create-held'

export const isQuickRow = (id: unknown) => id === QUICK_ROW_ID || id === QUICK_HELD_ID

export interface QuickSlot {
  date: string
  endDate: string
  startTime: string
  endTime: string
  isAllDay: boolean
  kind: Kind
  title: string
  suggested?: string
  leaveType?: string
  calendar: string
  color?: string
}

const untitled = (kind: Kind) =>
  ({
    event: __('Untitled event'),
    'time-off': __('Time off'),
    leave: __('Leave'),
  })[kind]

export function useQuickCreate(leaveColor: () => string | undefined = () => undefined) {
  const slot = ref<QuickSlot | null>(null)
  const anchor = shallowRef<Element | null>(null)
  const opened = ref(0)
  let last: Pick<QuickSlot, 'calendar' | 'color'> = { calendar: '' }

  const open = (
    at: { date: string; time: string | null; allDay: boolean },
    cell: Element | null,
    fallback?: Pick<QuickSlot, 'calendar' | 'color'>,
  ) => {
    const on = last.calendar || !fallback ? last : fallback
    const startTime = at.time ?? defaultStartTime(at.date)
    slot.value = {
      date: at.date,
      endDate: at.date,
      startTime,
      endTime: endAfter(startTime, DEFAULT_DURATION_MINUTES),
      isAllDay: at.allDay,
      kind: 'event',
      title: '',
      calendar: on.calendar,
      color: on.color,
    }
    anchor.value = cell
    opened.value += 1
  }

  const close = () => {
    if (slot.value) last = { calendar: slot.value.calendar, color: slot.value.color }
    slot.value = null
    anchor.value = null
  }

  const row = computed(() => {
    const made = slot.value
    if (!made) return null
    const whole = made.isAllDay || made.kind === 'leave'
    return {
      id: QUICK_ROW_ID,
      title:
        (made.kind !== 'leave' && made.title.trim()) ||
        (made.kind === 'event' && made.suggested) ||
        (made.kind === 'leave' && made.leaveType) ||
        untitled(made.kind),
      fromDate: made.date,
      toDate: made.endDate,
      fromTime: made.startTime,
      toTime: made.endTime,
      isAllDay: whole,
      isFullDay: whole,
      isDraft: true,
      color: made.kind === 'leave' ? leaveColor() : made.color,
      calendars: [],
    }
  })

  const held = shallowRef<NonNullable<typeof row.value> | null>(null)
  const hold = () => {
    held.value = row.value && { ...row.value, id: QUICK_HELD_ID }
  }
  const release = () => (held.value = null)
  const rows = computed(() => [held.value, row.value].filter((made) => made !== null))

  const moveTo = (moved: {
    fromDate?: string
    toDate?: string
    fromTime?: string
    toTime?: string
  }) => {
    const made = slot.value
    if (!made) return
    if (moved.fromDate) {
      const days = dayjs(made.endDate).diff(made.date, 'day')
      made.date = moved.fromDate
      made.endDate = moved.toDate ?? dayjs(moved.fromDate).add(days, 'day').format('YYYY-MM-DD')
    }
    if (made.isAllDay || !moved.fromTime || !moved.toTime) return
    made.startTime = moved.fromTime.slice(0, 5)
    made.endTime = moved.toTime.slice(0, 5)
  }

  const draft = (): NewEventDraft | undefined => {
    const made = slot.value
    if (!made) return undefined
    return {
      title: made.title.trim(),
      start: { date: made.date, time: made.isAllDay ? undefined : made.startTime },
      end: { date: made.endDate, time: made.isAllDay ? undefined : made.endTime },
      calendar: made.calendar,
    }
  }

  return { slot, anchor, opened, row, rows, open, close, hold, release, moveTo, draft }
}
