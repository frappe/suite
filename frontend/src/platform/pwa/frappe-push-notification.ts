import { initializeApp } from 'firebase/app'
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported,
  onMessage as onFCMMessage,
  type MessagePayload,
  type Messaging,
} from 'firebase/messaging'

import { api, client } from '@/api'

type WebConfigType = {
  projectId: string
  appId: string
  apiKey: string
  authDomain: string
  messagingSenderId: string
}

type OnMessageCallback = (payload: MessagePayload) => void

export type PushApp = 'mail' | 'calendar'

class FrappePushNotification {
  projectName: PushApp
  relayURL: string
  webConfig: WebConfigType | null
  vapidPublicKey: string
  token: string | null

  initialized: boolean
  messaging: Messaging | null
  serviceWorkerRegistration: ServiceWorkerRegistration | null

  onMessageHandler: OnMessageCallback | null

  constructor(projectName: PushApp, relayURL: string) {
    this.projectName = projectName
    this.relayURL = relayURL
    this.webConfig = null
    this.vapidPublicKey = ''
    this.token = null

    this.initialized = false
    this.messaging = null
    this.serviceWorkerRegistration = null

    this.onMessageHandler = null
  }

  async initialize(serviceWorkerRegistration: ServiceWorkerRegistration): Promise<void> {
    if (this.initialized) return

    this.serviceWorkerRegistration = serviceWorkerRegistration
    if (!(await isSupported())) return
    const config = await this.fetchWebConfig()
    this.messaging = getMessaging(initializeApp(config, this.projectName))
    this.onMessage(this.onMessageHandler)
    this.initialized = true
  }

  async appendConfigToServiceWorkerURL(url: string, parameter_name = 'config'): Promise<string> {
    const config = await this.fetchWebConfig()
    const encode_config = encodeURIComponent(JSON.stringify(config))
    return `${url}?${parameter_name}=${encode_config}`
  }

  async fetchWebConfig(): Promise<WebConfigType> {
    if (this.webConfig !== null && this.webConfig !== undefined) return this.webConfig

    const url = `${this.relayURL}/api/method/notification_relay.api.get_config?project_name=${this.projectName}`
    const response = await fetch(url)
    const response_json = await response.json()
    this.webConfig = response_json.config
    return this.webConfig!
  }

  async fetchVapidPublicKey(): Promise<string> {
    if (this.vapidPublicKey !== '') return this.vapidPublicKey

    const url = `${this.relayURL}/api/method/notification_relay.api.get_config?project_name=${this.projectName}`
    const response = await fetch(url)
    const response_json = await response.json()
    this.vapidPublicKey = response_json.vapid_public_key
    return this.vapidPublicKey
  }

  onMessage(callback: OnMessageCallback | null): void {
    if (callback == null) return
    this.onMessageHandler = callback
    if (this.messaging == null) return
    onFCMMessage(this.messaging, this.onMessageHandler)
  }

  isNotificationEnabled() {
    return localStorage.getItem(`firebase_token_${this.projectName}`) !== null
  }

  async enableNotification(): Promise<{ permission_granted: boolean; token: string }> {
    if (!(await isSupported()))
      throw new Error('Push notifications are not supported on your device')

    if (this.token != null) return { permission_granted: true, token: this.token }

    const permission =
      Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (permission !== 'granted') return { permission_granted: false, token: '' }

    const token = await this.currentToken()
    return { permission_granted: true, token }
  }

  async refreshToken(): Promise<void> {
    if (!this.messaging || !this.isNotificationEnabled()) return
    if (Notification.permission !== 'granted') return
    await this.currentToken()
  }

  async currentToken(): Promise<string> {
    const oldToken = localStorage.getItem(`firebase_token_${this.projectName}`)
    const vapidKey = await this.fetchVapidPublicKey()
    const newToken = await getToken(this.messaging!, {
      vapidKey: vapidKey,
      serviceWorkerRegistration: this.serviceWorkerRegistration!,
    })
    if (oldToken !== newToken) {
      if (oldToken) await this.unregisterTokenHandler(oldToken)

      if (!(await this.registerTokenHandler(newToken)))
        throw new Error('Failed to subscribe to push notification')

      localStorage.setItem(`firebase_token_${this.projectName}`, newToken)
    }
    this.token = newToken
    return newToken
  }

  async disableNotification(): Promise<void> {
    if (this.token == null) this.token = localStorage.getItem(`firebase_token_${this.projectName}`)
    if (this.token == null || this.token === '') return

    try {
      await deleteToken(this.messaging!)
    } catch (e) {
      console.error('Failed to delete token from firebase')
      console.error(e)
    }
    try {
      await this.unregisterTokenHandler(this.token)
    } catch (e) {
      console.error('Failed to unsubscribe from push notification')
      console.error(e)
    }
    localStorage.removeItem(`firebase_token_${this.projectName}`)
    this.token = null
  }

  async forgetToken(): Promise<void> {
    try {
      await deleteToken(this.messaging!)
    } catch (e) {
      console.error('Failed to delete token from firebase')
      console.error(e)
    }
    localStorage.removeItem(`firebase_token_${this.projectName}`)
    this.token = null
  }

  async registerTokenHandler(token: string): Promise<boolean> {
    try {
      const result = await client.mutation(
        api.suite.push.subscribe,
        { fcm_token: token, apps: [this.projectName] },
        { silent: true },
      )
      return result.success
    } catch (e) {
      console.error(e)
      return false
    }
  }

  async unregisterTokenHandler(token: string): Promise<boolean> {
    try {
      const result = await client.mutation(
        api.suite.push.unsubscribe,
        { fcm_token: token, apps: [this.projectName] },
        { silent: true },
      )
      return result.success
    } catch (e) {
      console.error(e)
      return false
    }
  }
}

export default FrappePushNotification
