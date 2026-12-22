import type { RouteRecordRaw } from 'vue-router'

import { calendarGuard } from '@/apps/calendar/router'

const ShortcutRedirect = { render: () => null }

export const routes: RouteRecordRaw[] = [
  {
    path: '',
    component: () => import('@/apps/calendar/pages/CalendarLayout.vue'),
    children: [
      {
        path: 'account/:accountId/month/:year?/:month?/:day?',
        name: 'calendar-month',
        component: () => import('@/apps/calendar/pages/CalendarView.vue'),
      },
      {
        path: 'account/:accountId/week/:year?/:month?/:day?',
        name: 'calendar-week',
        component: () => import('@/apps/calendar/pages/CalendarView.vue'),
      },
      {
        path: 'account/:accountId/day/:year?/:month?/:day?',
        name: 'calendar-day',
        component: () => import('@/apps/calendar/pages/CalendarView.vue'),
      },
      {
        path: 'account/:accountId/agenda/:year?/:month?/:day?',
        name: 'calendar-agenda',
        component: () => import('@/apps/calendar/pages/CalendarView.vue'),
      },
      {
        path: 'account/:accountId/search',
        name: 'calendar-search',
        component: () => import('@/apps/calendar/pages/CalendarView.vue'),
      },
      {
        path: 'account/:accountId/profile',
        name: 'calendar-profile',
        component: () => import('@/apps/calendar/pages/ProfileView.vue'),
      },
      {
        path: '',
        name: 'calendar-root-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'account/:accountId?',
        name: 'calendar-account-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'account/:accountId/:year(\\d+)/:month(\\d+)/:day(\\d+)',
        name: 'calendar-date-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'month/:year?/:month?/:day?',
        name: 'calendar-month-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'week/:year?/:month?/:day?',
        name: 'calendar-week-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'day/:year?/:month?/:day?',
        name: 'calendar-day-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'agenda/:year?/:month?/:day?',
        name: 'calendar-agenda-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'search',
        name: 'calendar-search-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
    ].map((route) => ({ ...route, beforeEnter: calendarGuard })),
  },
]
