import { useKeyboardShortcut } from 'frappe-ui'
import { reactive } from 'vue'

import { useInteractionWithin } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'

import { pushToTalkEnabled } from '../data/mediaPreferences'

export const meetingControls = reactive({
  toggleMicrophone: async () => {},
  toggleCamera: async () => {},
  isMicOn: false,
})

export function useOwnsKeyboard() {
  const inContentShare = useInteractionWithin(
    (target) => !!target.closest('[data-content-share-document]'),
  )
  return () => isNotTyping() && !inContentShare.value
}

export function useKeyboardShortcuts(isActive?: () => boolean) {
  const isActiveFn = isActive || (() => true)
  const ownsKeyboard = useOwnsKeyboard()

  let unmutedByPushToTalk = false

  useKeyboardShortcut([
    {
      combo: 'Mod+D',
      description: __('Toggle microphone'),
      group: __('Meeting controls'),
      enabled: ownsKeyboard,
      handler: () => {
        if (isActiveFn()) meetingControls.toggleMicrophone()
      },
    },
    {
      combo: 'Mod+E',
      description: __('Toggle camera'),
      group: __('Meeting controls'),
      enabled: ownsKeyboard,
      handler: () => {
        if (isActiveFn()) meetingControls.toggleCamera()
      },
    },
    {
      combo: 'Space',
      description: __('Push to talk'),
      group: __('Meeting controls'),
      enabled: () => pushToTalkEnabled.value && ownsKeyboard(),
      onHold: () => {
        if (isActiveFn() && pushToTalkEnabled.value && !meetingControls.isMicOn) {
          unmutedByPushToTalk = true
          meetingControls.toggleMicrophone()
        }
      },
      onRelease: () => {
        if (unmutedByPushToTalk) {
          unmutedByPushToTalk = false
          if (meetingControls.isMicOn) {
            meetingControls.toggleMicrophone()
          }
        }
      },
    },
  ])
}

function isNotTyping() {
  return !document.activeElement?.closest(
    'input, textarea, [contenteditable="true"], [contenteditable=""]',
  )
}
