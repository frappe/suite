import { computed } from 'vue'

import { api, useQuery } from '@/api'
import { translate as __ } from '@/platform/translation'

export function useFrappeSite() {
  const account = useQuery(api.suite.frappeAccount.get)
  return computed(() => {
    const url = account.data?.site_url
    return url ? new URL(url).host : __('ERPNext')
  })
}
