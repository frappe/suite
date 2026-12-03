import { computed, ref, type WritableComputedRef } from 'vue'

import { readBoolean, writeBoolean } from '@/utils/localStorage'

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
    presenceToastsEnabled: storedBoolean('notificationPref.presenceToastsEnabled', true),
  }
}

const preferences = createNotificationPreferences()

export const notificationChimesEnabled = preferences.chimesEnabled
export const presenceToastsEnabled = preferences.presenceToastsEnabled
