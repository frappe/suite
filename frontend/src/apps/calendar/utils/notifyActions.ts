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

export const notifyUpdateModal = () => ({
  title: __('Notify participants'),
  icon: 'lucide-bell',
  message: __('Send an email to let attendees know this event has been updated?'),
})

/**
 * Whether anyone but the person themself is on the guest list.
 * @param people the guests
 * @param own the person's own addresses
 */
export const invitesOthers = (
  people: readonly { email?: unknown }[] | null | undefined,
  own: readonly { email: string }[] | undefined,
) => people?.some((person) => (own ?? []).every((mine) => mine.email !== person.email)) ?? false
