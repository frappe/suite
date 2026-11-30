import { computed } from 'vue'

import { api, useQuery } from '@/api'
import { userStore } from '@/apps/mail/stores/user'
import { formatBytes } from '@/apps/mail/utils'

export function useQuota() {
  const store = userStore()

  const quota = useQuery(api.mail.settings.quota, () =>
    store.accountId ? { account: store.accountId } : false,
  )

  const isLimited = computed(() => (quota.data?.disk_quota ?? 0) > 0)

  const usedPercentage = computed(() => quota.data?.used_percentage ?? 0)

  const isCritical = computed(() => isLimited.value && usedPercentage.value > CRITICAL_FROM)

  const label = computed(() => {
    if (!quota.data) return ''
    if (!isLimited.value) return __('Unlimited ({0} used)', [formatBytes(quota.data.used_quota)])
    return __('{0}% of {1} used', [
      quota.data.used_percentage.toFixed(2),
      formatBytes(quota.data.disk_quota),
    ])
  })

  return { quota, isLimited, usedPercentage, isCritical, label }
}

const CRITICAL_FROM = 80
