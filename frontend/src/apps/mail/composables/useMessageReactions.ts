import { toast } from 'frappe-ui'
import { inject, reactive, type ComputedRef } from 'vue'

import { api, useMutation } from '@/api'
import type { Mail, MailReaction, UserResource } from '@/apps/mail/types'
import { raiseToast } from '@/apps/mail/utils'
import { useUndo } from '@/apps/mail/utils/composables'
import { hasReacted } from '@/apps/mail/utils/reactions'
import { undoSendPeriodOf } from '@/apps/mail/utils/undoSend'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

export function useMessageReactions(
  account: () => string,
  ownEmails: ComputedRef<Set<string>>,
  reload: () => void,
) {
  const user = inject<UserResource>('$user')
  const { setUndoAction, retireUndoAction } = useUndo()
  const send = useMutation(api.mail.messages.react)

  const sending = reactive(new Map<string, MailReaction[]>())

  const reactionsOn = (mail: Mail): MailReaction[] => [
    ...(mail.reactions ?? []),
    ...(sending.get(mail.id) ?? []).filter(
      (reaction) => !hasReacted(mail.reactions, reaction.emoji, ownEmails.value),
    ),
  ]

  const stopShowing = (mail: Mail, emoji: string) =>
    sending.set(
      mail.id,
      (sending.get(mail.id) ?? []).filter((reaction) => reaction.emoji !== emoji),
    )

  function react(mail: Mail, emoji: string) {
    if (mail.cannot_react) return void raiseToast(mail.cannot_react, 'error')
    if (hasReacted(reactionsOn(mail), emoji, ownEmails.value))
      return void raiseToast(__('You already reacted with {0}', [emoji]))

    const from_email = [...ownEmails.value][0] ?? null
    sending.set(mail.id, [...(sending.get(mail.id) ?? []), { emoji, from_name: null, from_email }])

    const accountId = account()
    const windowMs = undoSendPeriodOf(user?.data) * 1000

    const deliver = async () => {
      retireUndoAction(undoNow)
      try {
        await send.run({ account: accountId, id: mail.id, emoji })
        reload()
      } catch (error) {
        stopShowing(mail, emoji)
        raiseToast(
          (error instanceof TransportError &&
          error.type !== 'NetworkError' &&
          error.type !== 'AbortError'
            ? __(error.message)
            : null) || __('Could not react to this message'),
          'error',
        )
      }
    }
    const waiting = setTimeout(() => void deliver(), windowMs)

    const undoNow = () => {
      clearTimeout(waiting)
      toast.dismiss(shown)
      retireUndoAction(undoNow)
      stopShowing(mail, emoji)
    }
    setUndoAction(undoNow, { outlivesView: true })
    const shown = raiseToast(
      __('Reacted with {0}', [emoji]),
      'success',
      { label: __('Undo'), onClick: undoNow },
      windowMs,
    )
  }

  return { reactionsOn, react }
}
