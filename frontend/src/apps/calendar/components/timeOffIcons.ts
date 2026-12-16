import { CalendarOff, Gift, TreePalm } from 'lucide-vue-next'
import type { Component } from 'vue'

import { FRAPPE_HOLIDAYS, FRAPPE_LEAVE } from '@/apps/calendar/utils/calendars'
import { TIME_OFF } from '@/apps/calendar/utils/timeOff'

export const TIME_OFF_HOURS = `${TIME_OFF}-hours`

export const timeOffIcons = {
  [TIME_OFF]: CalendarOff,
  [TIME_OFF_HOURS]: CalendarOff,
  [FRAPPE_HOLIDAYS]: Gift,
  [FRAPPE_LEAVE]: TreePalm,
} satisfies Record<string, Component>
