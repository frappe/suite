import { toast } from 'frappe-ui'

import { api, useMutation } from '@/api'
import { translate as __ } from '@/platform/translation'

export const createdId = (result: unknown) =>
  typeof result === 'string'
    ? result
    : result && typeof result === 'object' && 'event_id' in result
      ? String(result.event_id)
      : ''

export function useDraftSaved(discarded: () => void = () => {}) {
  const discardDraft = useMutation(api.calendar.events.delete, { silent: true })
  const discard = (account: string, id: string) => ({
    label: __('Discard'),
    onClick: () =>
      discardDraft
        .run({ account, ids: [id], send_scheduling_messages: false })
        .then(() => {
          toast.success(__('Draft discarded'))
          discarded()
        })
        .catch(() => toast.error(__('Could not discard the draft. Try again.'))),
  })
  return (account: string, saving: Promise<unknown>): Promise<boolean> =>
    saving.then(
      (result) => {
        const id = createdId(result)
        toast.success(__('Draft saved'), id ? { action: discard(account, id) } : undefined)
        return true
      },
      () => {
        toast.error(__('Could not save the draft. Try again.'))
        return false
      },
    )
}
