import { toast } from 'frappe-ui'
import { h, onScopeDispose, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import MeetAvatar from '../components/MeetAvatar.vue'

export function useMeetingNotifications({
  chatOpen,
  toggleChat,
  avatarFor,
}: {
  chatOpen: () => boolean
  toggleChat: () => void
  avatarFor: (id: string) => string | null | undefined
}) {
  function showMeetingNotification(notification: {
    message: string
    fromUser: string
    fromName: string
    type: 'chat' | 'poll'
  }) {
    if (chatOpen()) return
    const openChat = () => {
      if (!chatOpen()) toggleChat()
    }
    const removeToastId = () => meetingNotificationIds.delete(toastId)
    const handleClick = () => {
      toast.dismiss(toastId)
      openChat()
    }
    const toastId = toast.custom(
      () =>
        h(
          'button',
          {
            type: 'button',
            class: 'flex w-full min-w-0 items-center gap-3 text-left focus-visible:outline-none',
            onClick: handleClick,
          },
          [
            h(MeetAvatar, {
              image: avatarFor(notification.fromUser),
              label: notification.fromName,
              size: 'lg',
            }),
            h(
              'span',
              {
                class: 'min-w-0 flex-1',
              },
              [
                h(
                  'span',
                  {
                    class: 'block truncate text-p-base font-medium text-ink-base',
                  },
                  notification.type === 'poll'
                    ? __('{0} started a poll', [notification.fromName])
                    : notification.fromName,
                ),
                h(
                  'span',
                  {
                    class: 'block truncate text-p-base text-ink-base',
                  },
                  notification.message,
                ),
              ],
            ),
          ],
        ),
      {
        position: 'top-right',
        duration: 5000,
        onDismiss: removeToastId,
        onAutoClose: removeToastId,
      },
    )
    meetingNotificationIds.add(toastId)
  }
  const meetingNotificationIds = new Set<string | number>()
  const clearMeetingNotifications = () => {
    for (const id of meetingNotificationIds) toast.dismiss(id)
    meetingNotificationIds.clear()
  }

  watch(chatOpen, (isOpen) => {
    if (isOpen) clearMeetingNotifications()
  })
  onScopeDispose(clearMeetingNotifications)
  return { showMeetingNotification, clearMeetingNotifications }
}
