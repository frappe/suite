import { useNow, useStorage } from '@vueuse/core'
import { watch } from 'vue'

import { toast } from '@/platform/feedback'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { CLOCK_MS, setUpTwoFactor, useTwoFactorDeadline } from '@/shell/twoFactorDeadline'

const REMINDER_MS = 15 * 1000

export function useTwoFactorReminder(shown: () => boolean): void {
  const session = useSession()
  const { due, urgent } = useTwoFactorDeadline()
  const now = useNow({ interval: CLOCK_MS })
  const lastReminder = useStorage('suite-2fa-reminder', '')

  watch(
    () =>
      shown() && urgent.value && due.value && due.value > now.value
        ? `${session.user.value?.id} ${now.value.toDateString()}`
        : null,
    (reminder) => {
      if (!reminder || !due.value || lastReminder.value === reminder) return
      lastReminder.value = reminder
      toast.warning(
        __('Set up two-factor authentication by {0}', [
          due.value.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        ]),
        { duration: REMINDER_MS, action: { label: __('Set up'), onClick: setUpTwoFactor } },
      )
    },
    { immediate: true },
  )
}
