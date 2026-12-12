import { computed, ref, watch } from 'vue'

import { userStore } from '@/apps/calendar/stores/user'
import { defaultCalendar, destinationOptions } from '@/apps/calendar/utils/calendars'

export type FormCalendarOption = ReturnType<typeof userStore>['calendarOptions'][number]

/**
 * The calendar a new event or time off goes on: one of the account's calendars it may write to,
 * the account's default until the person picks another. Call it in a component's setup.
 * @param account the account the entry is made in
 * @param initial the picked calendar as `account|calendar id`, or '' for the default
 */
export function useFormCalendar(account: () => string | undefined, initial = '') {
  const store = userStore()
  const calendar = ref(initial)
  const options = computed(() =>
    destinationOptions(store.calendarOptions, calendar.value).filter(
      (option) => option.account === account(),
    ),
  )
  watch(
    () => store.calendars.data,
    (calendars) => {
      const fallback = defaultCalendar(calendars)
      if (!calendar.value && fallback) calendar.value = `${account()}|${fallback.id}`
    },
    { immediate: true },
  )
  const calendarId = computed(() => calendar.value.split('|')[1] ?? '')
  const picked = computed(() => options.value.find((option) => option.value === calendar.value))
  return { calendar, options, calendarId, picked }
}
