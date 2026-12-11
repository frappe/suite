import { watch } from 'vue'
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router'

import { openSettings } from '@/platform/settings'

export const FRAPPE_ACCOUNT_OUTCOME = 'frappe'

export function useFrappeAccountReturn(route: RouteLocationNormalizedLoaded, router: Router) {
  watch(
    () => route.query[FRAPPE_ACCOUNT_OUTCOME],
    (outcome) => {
      if (!outcome) return
      const { [FRAPPE_ACCOUNT_OUTCOME]: _, ...query } = route.query
      router.replace({ query })
      openSettings('account.profile')
    },
    { immediate: true },
  )
}
