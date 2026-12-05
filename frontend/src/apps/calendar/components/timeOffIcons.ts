import { CalendarOff } from 'lucide-vue-next'
import { h, type FunctionalComponent } from 'vue'

import { TIME_OFF } from '@/apps/calendar/utils/timeOff'

export const TIME_OFF_HOURS = `${TIME_OFF}-hours`

export const timeOffIcons = {
  [TIME_OFF]: () => h(CalendarOff, { class: 'time-off-mark' }),
  [TIME_OFF_HOURS]: () => h(CalendarOff, { class: 'time-off-mark time-off-hours' }),
} satisfies Record<string, FunctionalComponent>

const marked = (type: string): type is keyof typeof timeOffIcons => type in timeOffIcons

export const timeOffIcon = (event: { type?: string }) =>
  event.type && marked(event.type) ? timeOffIcons[event.type] : undefined
