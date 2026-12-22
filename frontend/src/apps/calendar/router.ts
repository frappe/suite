import { onBeforeRouteUpdate, type RouteLocationNormalized } from 'vue-router'

import { userStore } from '@/apps/calendar/stores/user'
import { lastCalendarView } from '@/apps/calendar/utils/lastView'
import { useScreenSize } from '@/composables/useScreenSize'

type Params = Record<string, string | string[]>

const resolveShortcut = (
  name: string | symbol | null | undefined,
  params: Params,
  accountId: string,
) => {
  const { isMobile } = useScreenSize()
  const defaultRoute = {
    name: lastCalendarView() ?? (isMobile.value ? 'calendar-agenda' : 'calendar-month'),
    params: { accountId },
  }

  switch (name) {
    case 'calendar-date-shortcut':
      return { ...defaultRoute, params: { ...params, accountId } }
    case 'calendar-month-shortcut':
      return { name: 'calendar-month', params: { accountId, ...params } }
    case 'calendar-week-shortcut':
      return { name: 'calendar-week', params: { accountId, ...params } }
    case 'calendar-day-shortcut':
      return { name: 'calendar-day', params: { accountId, ...params } }
    case 'calendar-agenda-shortcut':
      return { name: 'calendar-agenda', params: { accountId, ...params } }
    case 'calendar-search-shortcut':
      return { name: 'calendar-search', params: { accountId } }
    default:
      return defaultRoute
  }
}

export const calendarGuard = async (to: RouteLocationNormalized) => {
  if (typeof to.name !== 'string' || !to.name.startsWith('calendar-')) return

  const store = userStore()
  await store.loadUser()
  const user = store.userResource.data

  store.resolveAccount(
    user?.accounts,
    typeof to.params.accountId === 'string' ? to.params.accountId : undefined,
  )
  const accountId = store.accountId

  if (to.meta.shortcut)
    return { ...resolveShortcut(to.name, to.params, accountId), query: to.query }
}

export const followRouteAccount = () =>
  onBeforeRouteUpdate((to, from) =>
    to.params.accountId === from.params.accountId ? true : calendarGuard(to),
  )
