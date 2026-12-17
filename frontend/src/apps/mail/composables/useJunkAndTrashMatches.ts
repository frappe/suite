import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api, useQuery, type InputOf } from '@/api'
import { junkAndTrashLabel } from '@/apps/mail/utils/composables'

type SearchFilter = NonNullable<InputOf<typeof api.mail.messages.search>['filter']>

/**
 * A Mail search leaves out mail found only in Junk or Trash. This is how many conversations that
 * left out and where they are, whether the search shows them anyway (the `junk_and_trash` route query key), and the
 * way to flip it. A search in one folder leaves nothing out.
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
