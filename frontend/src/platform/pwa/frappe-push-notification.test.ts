import { initializeApp } from 'firebase/app'
import { getMessaging, getToken, isSupported } from 'firebase/messaging'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import FrappePushNotification from './frappe-push-notification'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const relay = vi.hoisted(() => ({
  subscribed: new Set<string>(),
  calls: fromPartial<string[]>([]),
}))
vi.mock('firebase/app', () => ({ initializeApp: vi.fn() }))
vi.mock('firebase/messaging', () => ({
  deleteToken: vi.fn(),
  getMessaging: vi.fn(),
  getToken: vi.fn(),
  isSupported: vi.fn(async () => true),
  onMessage: vi.fn(),
}))
vi.mock('@/api', () => ({
  api: { suite: { push: { subscribe: 'subscribe', unsubscribe: 'unsubscribe' } } },
  client: {
    async mutation(op: 'subscribe' | 'unsubscribe', { apps }: { apps: string[] }) {
      relay.calls.push(`${op} ${apps}`)
      for (const app of apps)
        if (op === 'subscribe') relay.subscribed.add(app)
        else relay.subscribed.delete(app)
      return { success: true }
    },
  },
}))

beforeEach(() => {
  localStorage.clear()
  relay.subscribed = new Set()
  relay.calls = []
})

it('runs Mail and Calendar side by side, each on a Firebase app of its own', async () => {
  const firebase = await vi.importActual<typeof import('firebase/app')>('firebase/app')
  vi.mocked(initializeApp).mockImplementation(firebase.initializeApp)
  onTestFinished(async () => {
    vi.mocked(initializeApp).mockReset()
    await Promise.all(firebase.getApps().map((app) => firebase.deleteApp(app)))
  })
  const configs = { mail: { appId: '1:2:web:mail' }, calendar: { appId: '1:2:web:calendar' } }
  vi.stubGlobal('fetch', async (url: string) => ({
    json: async () => ({ config: url.endsWith('calendar') ? configs.calendar : configs.mail }),
  }))

  const apps = (['mail', 'calendar'] as const).map(
    (app) => new FrappePushNotification(app, 'https://relay.test'),
  )
  for (const push of apps) await push.initialize(fromPartial<ServiceWorkerRegistration>({}))

  expect(apps.every((push) => push.initialized)).toBe(true)
})

it('starts no messaging in a browser Firebase does not support, such as iPhone Safari', async () => {
  vi.mocked(isSupported).mockResolvedValueOnce(false)
  const push = new FrappePushNotification('mail', 'https://relay.test')

  await push.initialize(fromPartial<ServiceWorkerRegistration>({}))

  expect(getMessaging).not.toHaveBeenCalled()
  expect(push.messaging).toBeNull()
})

describe('a device already notified, as the app starts', () => {
  async function startedDevice(token: string) {
    localStorage.setItem('firebase_token_mail', token)
    relay.subscribed = new Set(['mail'])
    vi.stubGlobal('Notification', { permission: 'granted' })
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ vapid_public_key: 'vapid' }) }))
    const push = new FrappePushNotification('mail', 'https://relay.test')
    await push.initialize(fromPartial<ServiceWorkerRegistration>({}))
    push.messaging = fromPartial({})
    return push
  }

  it('moves the relay to the new token Firebase gives when the browser dropped the old subscription', async () => {
    const push = await startedDevice('token-dropped')
    vi.mocked(getToken).mockResolvedValueOnce('token-renewed')

    await push.refreshToken()

    expect(relay.calls).toEqual(['unsubscribe mail', 'subscribe mail'])
    expect(localStorage.getItem('firebase_token_mail')).toBe('token-renewed')
  })

  it('tells the relay nothing while the token still holds', async () => {
    const push = await startedDevice('token-live')
    vi.mocked(getToken).mockResolvedValueOnce('token-live')

    await push.refreshToken()

    expect(relay.calls).toEqual([])
  })
})

it('does not ask again once the user has said yes: Safari refuses a second ask from one tap', async () => {
  const requestPermission = vi.fn(async () => 'denied')
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission })
  vi.stubGlobal('fetch', async () => ({ json: async () => ({ vapid_public_key: 'vapid' }) }))
  vi.mocked(getToken).mockResolvedValueOnce('token-new')
  const push = new FrappePushNotification('mail', 'https://relay.test')
  await push.initialize(fromPartial<ServiceWorkerRegistration>({}))
  push.messaging = fromPartial({})

  const result = await push.enableNotification()

  expect(requestPermission).not.toHaveBeenCalled()
  expect(result).toEqual({ permission_granted: true, token: 'token-new' })
})
