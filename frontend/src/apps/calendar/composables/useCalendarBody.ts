import { onScopeDispose, watch } from 'vue'

import '@/apps/calendar/composables/useCalendarBody.css'

let holders = 0

export function useCalendarBody(active: () => boolean = () => true): void {
  let holding = false
  const hold = (next: boolean) => {
    if (next === holding) return
    holding = next
    holders += next ? 1 : -1
    document.body.classList.toggle('calendar-app', holders > 0)
    document.body.style.setProperty('--calendar-draft-label', JSON.stringify(__('Draft')))
  }
  watch(active, hold, { immediate: true })
  onScopeDispose(() => hold(false))
}
