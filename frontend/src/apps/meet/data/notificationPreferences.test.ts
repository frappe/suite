import { afterEach, describe, expect, it, onTestFinished } from 'vitest'

import {
  chatChimeEnabled,
  createNotificationPreferences,
  isChimeEnabled,
  notificationChimesEnabled,
} from './notificationPreferences'

afterEach(() => {
  localStorage.clear()
})

describe('meeting notification preferences', () => {
  it('shows join and leave notifications until the user turns them off', () => {
    expect(createNotificationPreferences().presenceToastsEnabled.value).toBe(true)

    createNotificationPreferences().presenceToastsEnabled.value = false

    expect(createNotificationPreferences().presenceToastsEnabled.value).toBe(false)
    expect(createNotificationPreferences().chimesEnabled.value).toBe(true)
  })

  it('silences every meeting sound with the main setting, and one kind with its own', () => {
    onTestFinished(() => {
      notificationChimesEnabled.value = true
      chatChimeEnabled.value = true
    })
    chatChimeEnabled.value = false
    expect([isChimeEnabled('chat'), isChimeEnabled('lobby')]).toEqual([false, true])
    notificationChimesEnabled.value = false
    expect([isChimeEnabled('lobby'), isChimeEnabled('recordingOn')]).toEqual([false, false])
  })
})
