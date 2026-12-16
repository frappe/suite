import { h, type FunctionalComponent } from 'vue'

import { FRAPPE_HOLIDAYS, FRAPPE_LEAVE } from '@/apps/calendar/utils/calendars'
import { TIME_OFF } from '@/apps/calendar/utils/timeOff'

export const TIME_OFF_HOURS = `${TIME_OFF}-hours`

export const timeOffIcons = {
  [TIME_OFF]: () => h('span', { class: 'lucide-calendar-off leading-mark', 'aria-hidden': 'true' }),
  [TIME_OFF_HOURS]: () =>
    h('span', { class: 'lucide-calendar-off leading-mark', 'aria-hidden': 'true' }),
  [FRAPPE_HOLIDAYS]: () => h('span', { class: 'lucide-gift leading-mark', 'aria-hidden': 'true' }),
  [FRAPPE_LEAVE]: () =>
    h('span', { class: 'lucide-tree-palm leading-mark', 'aria-hidden': 'true' }),
} satisfies Record<string, FunctionalComponent>

const marked = (type: string): type is keyof typeof timeOffIcons => type in timeOffIcons

export const timeOffIcon = (event: { type?: string }) =>
  event.type && marked(event.type) ? timeOffIcons[event.type] : undefined
