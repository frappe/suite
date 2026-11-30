import { VIEW_ROUTES } from '@/apps/calendar/utils/mobileView'

const STORAGE_KEY = 'calendar-view'

export const rememberCalendarView = (name: unknown) => {
  if (typeof name !== 'string' || !VIEW_ROUTES.includes(name)) return
  try {
    localStorage.setItem(STORAGE_KEY, name)
  } catch {}
}

export const lastCalendarView = (): string | null => {
  let stored: string | null = null
  try {
    stored = localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
  return stored && VIEW_ROUTES.includes(stored) ? stored : null
}
