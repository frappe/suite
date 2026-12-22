import type { Dayjs } from 'dayjs/esm'
import { computed } from 'vue'

import dayjs from '@/apps/calendar/utils/dayjs'
import { firstDayOfWeek } from '@/platform/workspace'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const weekStart = computed(() => Math.max(WEEKDAYS.indexOf(firstDayOfWeek.value), 0))

export const weekColumn = (day: Dayjs) => (day.day() - weekStart.value + 7) % 7

export const startOfWeek = (day: Dayjs) => day.startOf('day').subtract(weekColumn(day), 'day')

export const weekdayInitials = computed(() =>
  Array.from({ length: 7 }, (_, index) =>
    dayjs()
      .day((index + weekStart.value) % 7)
      .format('dd')
      .charAt(0),
  ),
)
