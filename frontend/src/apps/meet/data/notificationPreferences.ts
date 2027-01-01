import { computed, ref, type WritableComputedRef } from 'vue'

import { readBoolean, writeBoolean } from '@/utils/localStorage'

import type { Chime } from '../chimes/meetingChimes'

function storedBoolean(key: string, fallback: boolean): WritableComputedRef<boolean> {
  const value = ref(readBoolean(key, fallback))
  return computed({
    get: () => value.value,
    set: (next) => {
      value.value = next
      writeBoolean(key, next)
    },
  })
}

export function createNotificationPreferences() {
  return {
    chimesEnabled: storedBoolean('notificationPref.chimesEnabled', true),
    lobbyChimeEnabled: storedBoolean('notificationPref.lobbyChimeEnabled', true),
    chatChimeEnabled: storedBoolean('notificationPref.chatChimeEnabled', true),
    handChimeEnabled: storedBoolean('notificationPref.handChimeEnabled', true),
    joinChimeEnabled: storedBoolean('notificationPref.joinChimeEnabled', true),
    presenceToastsEnabled: storedBoolean('notificationPref.presenceToastsEnabled', true),
  }
}

const preferences = createNotificationPreferences()

export const notificationChimesEnabled = preferences.chimesEnabled
export const lobbyChimeEnabled = preferences.lobbyChimeEnabled
export const chatChimeEnabled = preferences.chatChimeEnabled
export const handChimeEnabled = preferences.handChimeEnabled
export const joinChimeEnabled = preferences.joinChimeEnabled
export const presenceToastsEnabled = preferences.presenceToastsEnabled

export function isChimeEnabled(chime: Chime): boolean {
  if (!notificationChimesEnabled.value) return false
  switch (chime) {
    case 'lobby':
      return lobbyChimeEnabled.value
    case 'chat':
      return chatChimeEnabled.value
    case 'hand':
      return handChimeEnabled.value
    case 'join':
      return joinChimeEnabled.value
    default:
      return true
  }
}
