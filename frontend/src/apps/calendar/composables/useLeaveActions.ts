import { toast } from 'frappe-ui'
import { Ban, ExternalLink, Trash2 } from 'lucide-vue-next'
import { computed, ref } from 'vue'

import { api, useMutation } from '@/api'
import { FRAPPE_LEAVE, isFromFrappe } from '@/apps/calendar/utils/calendars'
import { useFrappeAccount } from '@/platform/frappe-account'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

type LeaveAction = 'approve' | 'cancel' | 'delete'

interface LeaveEvent {
  account?: string
  event_id?: string
  calendars?: { calendar_id?: string }[]
  may_act?: Record<LeaveAction, boolean>
}

const WORDS = {
  approve: {
    label: __('Approve'),
    success: __('Leave approved'),
    failure: __('Could not approve the leave'),
  },
  cancel: {
    label: __('Cancel leave'),
    icon: Ban,
    success: __('Leave cancelled'),
    failure: __('Could not cancel the leave'),
  },
  delete: {
    label: __('Delete'),
    icon: Trash2,
    success: __('Leave application deleted'),
    failure: __('Could not delete the leave application'),
  },
}

/**
 * What the person may do to their own leave from Calendar: open it in ERPNext, and approve, cancel
 * or delete it on their connected Frappe site, each offered only when that site says they may.
 * Call it in a component's setup.
 * @param getEvent the event on show; anything but leave from Frappe HR offers nothing
 * @param onDone what the host does once the site has acted
 * @returns `options` for the host's dropdown, `mayApprove` and `approve` for its approve button,
 *   `isActing` for their disabled state, and `isApproving` for the button's spinner
 */
export function useLeaveActions(getEvent: () => LeaveEvent | undefined, onDone: () => void) {
  const event = computed(() => getEvent())
  const name = computed(() => {
    const shown = event.value
    if (!shown || !isFromFrappe(shown)) return ''
    if (shown.calendars?.[0]?.calendar_id !== FRAPPE_LEAVE) return ''
    return (shown.event_id ?? '').replace(/^leave-/, '')
  })
  const allowed = computed(() => (name.value ? event.value?.may_act : undefined))

  const act = useMutation(api.calendar.frappeAccount.actOnLeave, { silent: true })
  const acting = ref<LeaveAction | null>(null)
  const run = (action: LeaveAction) => {
    const words = WORDS[action]
    acting.value = action
    act
      .run({ name: name.value, action })
      .then(() => {
        toast.success(words.success)
        onDone()
      })
      .catch((error: unknown) =>
        toast.error(
          (error instanceof TransportError &&
          error.type !== 'NetworkError' &&
          error.type !== 'AbortError'
            ? error.message
            : null) || words.failure,
        ),
      )
      .finally(() => (acting.value = null))
  }

  const { account } = useFrappeAccount()
  const siteUrl = computed(() => account.data?.site_url)
  const openOnSite = () =>
    window.open(
      `${siteUrl.value}/app/leave-application/${encodeURIComponent(name.value)}`,
      '_blank',
      'noopener',
    )

  const options = computed(() => [
    ...(name.value && siteUrl.value
      ? [{ label: __('Open in ERPNext'), icon: ExternalLink, onClick: openOnSite }]
      : []),
    ...(['cancel', 'delete'] as const)
      .filter((action) => allowed.value?.[action])
      .map((action) => ({
        label: WORDS[action].label,
        icon: WORDS[action].icon,
        theme: 'red' as const,
        onClick: () => run(action),
      })),
  ])

  return {
    options,
    mayApprove: computed(() => !!allowed.value?.approve),
    approve: () => run('approve'),
    isActing: computed(() => act.isPending),
    isApproving: computed(() => acting.value === 'approve'),
  }
}
