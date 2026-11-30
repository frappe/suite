import { initializeApp } from 'firebase/app'
import { getMessaging } from 'firebase/messaging/sw'

import {
  isSuitePushNotification,
  openNotificationTarget,
  pushNotification,
  suitePush,
  type PushPayload,
} from '@/platform/pwa/notification'

declare const self: ServiceWorkerGlobalScope

const jsonConfig = new URL(location.href).searchParams.get('config')

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  if (!isSuitePushNotification(event.notification.data)) return
  event.stopImmediatePropagation()
  event.notification.close()
  event.waitUntil(
    openNotificationTarget(self.clients, self.location.origin, event.notification.data),
  )
})

self.addEventListener('push', (event: PushEvent) => {
  const payload = suitePushIn(event)
  if (!payload) return
  event.stopImmediatePropagation()
  event.waitUntil(self.registration.showNotification(...pushNotification(payload)))
})

function suitePushIn(event: PushEvent): PushPayload | null {
  try {
    return suitePush(event.data?.json())
  } catch {
    return null
  }
}

try {
  getMessaging(initializeApp(JSON.parse(jsonConfig ?? 'null')))
} catch (error) {
  console.log('Failed to initialize Firebase:', error)
}

self.skipWaiting()
self.clients.claim()
console.log('Service Worker Initialized')
