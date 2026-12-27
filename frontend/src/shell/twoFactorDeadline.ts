import { useNow } from '@vueuse/core'
import { computed, type ComputedRef } from 'vue'

import { api, useQuery } from '@/api'
import { useSession } from '@/platform/session'
import { openSettings } from '@/platform/settings'

const URGENT_MS = 3 * 24 * 60 * 60 * 1000
export const CLOCK_MS = 60 * 1000

export interface TwoFactorDeadline {
  due: ComputedRef<Date | null>
  urgent: ComputedRef<boolean>
}

export const setUpTwoFactor = () => openSettings('account.security')

export function useTwoFactorDeadline(): TwoFactorDeadline {
  const session = useSession()
  const account = useQuery(api.suite.account.get, () =>
    session.status.value === 'authenticated' ? {} : false,
  )
  const now = useNow({ interval: CLOCK_MS })
  const due = computed(() => {
    const deadline = account.data?.security_enrollment_deadline
    return deadline ? new Date(deadline) : null
  })
  const urgent = computed(
    () => due.value !== null && due.value.getTime() - now.value.getTime() <= URGENT_MS,
  )
  return { due, urgent }
}
