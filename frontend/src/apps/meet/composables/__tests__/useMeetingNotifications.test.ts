import { toast } from 'frappe-ui'
import { expect, it, onTestFinished, vi } from 'vitest'
import { effectScope } from 'vue'

import { useMeetingNotifications } from '../useMeetingNotifications'

vi.mock('frappe-ui', () => ({ toast: { custom: vi.fn(() => 1), dismiss: vi.fn() } }))
vi.mock('../../components/MeetAvatar.vue', () => ({ default: {} }))

it('shows a message on screen only while chat is closed', () => {
  let isOpen = true
  const scope = effectScope()
  onTestFinished(() => scope.stop())
  const { showMeetingNotification } = scope.run(() =>
    useMeetingNotifications({
      chatOpen: () => isOpen,
      toggleChat: vi.fn(),
      avatarFor: () => null,
    }),
  )!
  const message = { message: 'Hello', fromUser: 'bob', fromName: 'Bob', type: 'chat' } as const
  showMeetingNotification(message)
  expect(toast.custom).not.toHaveBeenCalled()
  isOpen = false
  showMeetingNotification(message)
  expect(toast.custom).toHaveBeenCalledOnce()
})
