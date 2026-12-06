import { computed } from 'vue'

import { api, useQuery, type OutputOf } from '@/api'
import { eventStartLocal, isAllDayEvent } from '@/apps/calendar/utils/eventTime'
import type { PaletteSearch, PaletteSearchResult, PaletteSearchSource } from '@/platform/contracts'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

const RESULT_LIMIT = 5

type FoundEvent = OutputOf<typeof api.calendar.events.search>[number]

function useDefaultAccount(enabled: () => boolean): () => string | false {
  const user = useQuery(api.mail.account.get, () => (enabled() ? {} : false))
  const accountId = computed(() => {
    const accounts = (user.data?.accounts ?? []).filter((account) => account.in_calendar)
    const stored = storedAccountId()
    const account =
      accounts.find((candidate) => candidate.id === stored) ??
      accounts.find((candidate) => candidate.is_personal) ??
      accounts[0]
    return account?.id ?? false
  })
  return () => accountId.value
}

function storedAccountId(): string | null {
  try {
    return localStorage.getItem('mail-account-id')
  } catch {
    return null
  }
}

function eventResult(event: FoundEvent): PaletteSearchResult {
  const start = eventStartLocal(event)
  const account = event.account
  const id = event.master_id || event.id
  return {
    id: `${account}:${id}:${event.recurrence_id ?? ''}`,
    title: event.title || __('Untitled event'),
    icon: 'lucide-calendar text-ink-gray-7',
    location: new Intl.DateTimeFormat(
      undefined,
      isAllDayEvent(event) ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' },
    ).format(start.toDate()),
    to: {
      path: `/calendar/account/${encodeURIComponent(account)}/month/${start.year()}/${start.month() + 1}/${start.date()}`,
      query: { event: id, recurrence: event.recurrence_id || undefined, account },
    },
  }
}

function useEventSearch(term: () => string | false): PaletteSearch {
  const account = useDefaultAccount(() => Boolean(term()))
  const found = useQuery(api.calendar.events.search, () => {
    const text = term()
    const id = account()
    return text && id
      ? { account: id, text, limit: RESULT_LIMIT, time_zone: userTimeZone() }
      : false
  })
  const results = computed(() => (found.data ?? []).map(eventResult))
  return {
    get results() {
      return results.value
    },
    get isFetching() {
      return found.isFetching
    },
    cancel: () => found.cancel(),
  }
}

export const calendarPaletteSearch: PaletteSearchSource = {
  area: 'calendar',
  label: () => __('Calendar'),
  use: useEventSearch,
}
