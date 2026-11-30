import type { CalendarMode } from 'frappe-ui/experimental'
import { Columns3, Grid3x3, Rows3, SquareSquare } from 'lucide-vue-next'
import type { Component } from 'vue'

import dayjs from '@/apps/calendar/utils/dayjs'

export type MobileView = 'agenda' | 'day' | 'week' | 'month'

const VIEWS: Record<
  MobileView,
  { mode: CalendarMode; route: string; icon: Component; label: () => string }
> = {
  day: { mode: 'Day', route: 'calendar-day', icon: SquareSquare, label: () => __('Day') },
  week: { mode: 'Week', route: 'calendar-week', icon: Columns3, label: () => __('Week') },
  month: { mode: 'Month', route: 'calendar-month', icon: Grid3x3, label: () => __('Month') },
  agenda: { mode: 'Agenda', route: 'calendar-agenda', icon: Rows3, label: () => __('Agenda') },
}

export const MOBILE_VIEWS = ['day', 'week', 'month', 'agenda'] satisfies MobileView[]

export const viewIcon = (view: MobileView) => VIEWS[view].icon
export const viewLabel = (view: MobileView) => VIEWS[view].label()

export const routeForView = (view: MobileView) => VIEWS[view].route
export const modeForView = (view: MobileView) => VIEWS[view].mode

export const viewForRoute = (name: unknown): MobileView =>
  MOBILE_VIEWS.find((view) => VIEWS[view].route === name) ?? 'agenda'

export const viewForMode = (mode: unknown) => MOBILE_VIEWS.find((view) => VIEWS[view].mode === mode)

export const routeForMode = (mode: CalendarMode) => routeForView(viewForMode(mode)!)

export const modeForRoute = (name: unknown) => {
  const view = MOBILE_VIEWS.find((view) => VIEWS[view].route === name)
  return view && VIEWS[view].mode
}

export const VIEW_ROUTES = MOBILE_VIEWS.map((view) => VIEWS[view].route)

export const isViewRoute = (name: unknown): name is string =>
  typeof name === 'string' && VIEW_ROUTES.includes(name)

export const routeDate = (params: { year?: unknown; month?: unknown; day?: unknown }) => {
  const { year, month, day } = params
  const date = year && month && day ? dayjs(`${year}-${month}-${day}`, 'YYYY-M-D') : dayjs()
  return date.isValid() ? date : dayjs()
}
