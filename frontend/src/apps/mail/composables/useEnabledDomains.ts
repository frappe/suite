import { computed, type Ref } from 'vue'

import { api, useQuery } from '@/api'

export function useEnabledDomains(show: Ref<boolean | undefined>) {
  const domains = useQuery(api.mail.admin.domains.enabled, () => (show.value ? {} : false))
  const domainsError = computed(() => domains.error?.message ?? '')
  return { domains, domainsError }
}
