import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api, useQuery, type InputOf } from '@/api'
import { junkAndTrashLabel } from '@/apps/mail/utils/composables'

type SearchFilter = NonNullable<InputOf<typeof api.mail.messages.search>['filter']>

/**
 * @returns The mail a search left out for being only in Junk or Trash (none for a search in one
 * folder), whether the search shows it anyway (the `junk_and_trash` route query key), and the way to flip it.
 */
export function useJunkAndTrashMatches(search: {
  asked: () => boolean
  account: () => string
  filter: () => SearchFilter
  allAccounts: () => boolean
}) {
  const route = useRoute()
  const router = useRouter()

  const shown = computed(() => route.query.junk_and_trash != null)
  const counted = useQuery(api.mail.messages.junkAndTrashCount, () => {
    if (!search.asked()) return false
    const filter = search.filter()
    if (filter.inMailbox && !search.allAccounts()) return false
    return { account: search.account(), filter, all_accounts: search.allAccounts() }
  })
  const leftOut = computed(() => (search.asked() ? (counted.data ?? null) : null))

  const show = (on: boolean) => {
    const { junk_and_trash: _shown, ...query } = route.query
    void router.replace({ query: on ? { ...query, junk_and_trash: '1' } : query })
  }

  return {
    leftOut,
    shown,
    show,
    label: computed(() => (leftOut.value ? junkAndTrashLabel(leftOut.value, shown.value) : '')),
  }
}
