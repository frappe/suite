import { CalendarOff, Gift, TreePalm } from 'lucide-vue-next'
import { h, type FunctionalComponent } from 'vue'

import { FRAPPE_HOLIDAYS, FRAPPE_LEAVE } from '@/apps/calendar/utils/calendars'
import { TIME_OFF } from '@/apps/calendar/utils/timeOff'

export const TIME_OFF_HOURS = `${TIME_OFF}-hours`

export const timeOffIcons = {
  [TIME_OFF]: () => h(CalendarOff, { class: 'leading-mark' }),
  [TIME_OFF_HOURS]: () => h(CalendarOff, { class: 'leading-mark' }),
  [FRAPPE_HOLIDAYS]: () => h(Gift, { class: 'leading-mark' }),
  [FRAPPE_LEAVE]: () => h(TreePalm, { class: 'leading-mark' }),
} satisfies Record<string, FunctionalComponent>

const marked = (type: string): type is keyof typeof timeOffIcons => type in timeOffIcons

export const timeOffIcon = (event: { type?: string }) =>
  event.type && marked(event.type) ? timeOffIcons[event.type] : undefined
