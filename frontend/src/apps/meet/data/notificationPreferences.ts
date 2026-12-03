import { ref, type Ref } from 'vue'

import { readBoolean, writeBoolean } from '@/utils/localStorage'

export const notificationChimesEnabled: Ref<boolean> = ref(
  readBoolean('notificationPref.chimesEnabled', true),
)

export function setNotificationChimesEnabled(val: boolean): void {
  notificationChimesEnabled.value = !!val
  writeBoolean('notificationPref.chimesEnabled', notificationChimesEnabled.value)
}

export const presenceToastsEnabled: Ref<boolean> = ref(
  readBoolean('notificationPref.presenceToastsEnabled', true),
)

export function setPresenceToastsEnabled(val: boolean): void {
  presenceToastsEnabled.value = !!val
  writeBoolean('notificationPref.presenceToastsEnabled', presenceToastsEnabled.value)
}
