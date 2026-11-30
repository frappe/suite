import type { ComposeMailData } from '@/apps/mail/types'

export const composeName = (mail?: ComposeMailData) => {
  const kind =
    mail?.type ?? (mail?.forwarded_from_id ? 'forward' : mail?.in_reply_to ? 'reply' : undefined)
  if (kind === 'forward') return __('Forward')
  if (kind === 'replyAll') return __('Reply all')
  if (kind === 'reply') return __('Reply')
  return __('New message')
}
