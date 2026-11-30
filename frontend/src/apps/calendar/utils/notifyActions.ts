import type { DialogAction } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

export const notifyActions = (
  answer: (notify: boolean) => unknown,
  phone: boolean,
): DialogAction[] => {
  const send: DialogAction = {
    label: __('Send email'),
    variant: 'solid',
    onClick: () => void answer(true),
  }
  const skip: DialogAction = {
    label: __('Skip'),
    variant: 'outline',
    onClick: () => void answer(false),
  }
  return phone ? [send, skip] : [skip, send]
}
