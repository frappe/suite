import type { DialogAction } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

/**
 * The two answers to "Notify participants?", as the actions of an AdaptiveDialog. A computer's
 * dialog reads them left to right and ends on the one to press, Send Email; a phone's sheet stacks
 * them, with Send Email on top under the thumb and Cancel last.
 */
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
