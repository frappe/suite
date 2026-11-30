import { computed, readonly, ref, shallowRef, watch } from 'vue'

import { toast } from '@/platform/feedback'
import type { Session } from '@/platform/session'
import { translate } from '@/platform/translation'

import { notificationPathIn, notificationTargetIn } from './notification'
import SPLASH_DEVICES from './splash-devices.json'

declare global {
  interface Window {
    push_relay_server_url?: string
  }
}

export function installPwa(
  session: Pick<Session, 'status' | 'user' | 'onLogout'>,
  routes: PwaRoutes,
): void {
  installableApps = routes.apps
  signedInUser = () => session.user.value?.id ?? null
  watch(
    () => pwaAppAt(routes.path(), routes.apps),
    (app) => {
      loadedApp ??= app
      currentApp.value = app
      setPwaTags(app)
    },
    { immediate: true },
  )
  watch(
    session.status,
    (status) => {
      if (pushClient || status !== 'authenticated') return
      pushClient = registerPushServiceWorker(session.user.value?.id ?? null, pushApps())
    },
    { immediate: true },
  )
  followNotificationTaps(routes.open)
  session.onLogout(
    async () => {
      const push = await pushClient
      await push?.disableNotification()
      pushEnabled.value = false
      localStorage.removeItem(PUSH_OWNER_KEY)
    },
    { whileSignedIn: true },
  )
}

function followNotificationTaps(open: (path: string) => void): void {
  if (!('serviceWorker' in navigator)) return
  let followed: string | null = null
  navigator.serviceWorker.addEventListener('message', (event) => {
    const target = notificationTargetIn(event.data, window.location.origin)
    if (!target) return
    event.ports[0]?.postMessage('moving')
    if (target.id === followed) return
    followed = target.id
    open(target.path)
    notificationOpenedListeners.forEach((listener) => listener(target.path))
  })
}

const notificationOpenedListeners = new Set<(path: string) => void>()

export function onNotificationOpened(listener: (path: string) => void): () => void {
  notificationOpenedListeners.add(listener)
  return () => notificationOpenedListeners.delete(listener)
}

export async function closeNotifications(seen: (path: string) => boolean): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.getRegistration(PUSH_SERVICE_SCOPE)
    for (const shown of (await registration?.getNotifications()) ?? []) {
      const path = notificationPathIn(shown.data, window.location.origin)
      if (path !== null && seen(path)) shown.close()
    }
  } catch (error) {
    console.error('Failed to close notifications', error)
  }
}

export async function shownNotificationPaths(): Promise<string[]> {
  if (!('serviceWorker' in navigator)) return []
  try {
    const registration = await navigator.serviceWorker.getRegistration(PUSH_SERVICE_SCOPE)
    return ((await registration?.getNotifications()) ?? []).flatMap(
      (shown) => notificationPathIn(shown.data, window.location.origin) ?? [],
    )
  } catch {
    return []
  }
}

let pushClient: Promise<PushClient | null> | null = null
let signedInUser: () => string | null = () => null
const pushEnabled = ref(false)

function pushApps(): string[] {
  const app = launchedApp()
  if (standalone() && app !== 'suite') return [app]
  return installableApps.map((app) => app.id)
}

const LAUNCHED_KEY = 'suite_launched_app'

function launchedApp(): string {
  const loaded = loadedApp ?? currentApp.value
  try {
    const launched = sessionStorage.getItem(LAUNCHED_KEY)
    if (launched) return launched
    sessionStorage.setItem(LAUNCHED_KEY, loaded)
  } catch {}
  return loaded
}

export function useDevicePush() {
  const available = computed(
    () => !!pushRelayURL() && 'Notification' in window && 'serviceWorker' in navigator,
  )
  const enable = async (): Promise<boolean> => {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return false
    const push = await pushClient
    if (!push) throw new Error(translate('Notifications could not be set up on this device.'))
    const { permission_granted } = await push.enableNotification()
    pushEnabled.value = permission_granted
    const user = signedInUser()
    if (permission_granted && user) localStorage.setItem(PUSH_OWNER_KEY, user)
    return permission_granted
  }
  const disable = async () => {
    await (await pushClient)?.disableNotification()
    pushEnabled.value = false
  }
  return { available, enabled: readonly(pushEnabled), enable, disable }
}

export function useDevicePushSwitch() {
  const push = useDevicePush()
  const switching = ref(false)
  const toggle = async () => {
    if (switching.value) return
    switching.value = true
    try {
      if (push.enabled.value) await push.disable()
      else if (!(await push.enable()))
        toast.error(translate('Notifications are blocked for this site in the browser settings'))
    } catch {
      toast.error(translate('Could not enable notifications'))
    } finally {
      switching.value = false
    }
  }
  return {
    available: push.available,
    enabled: push.enabled,
    switching: readonly(switching),
    toggle,
  }
}

export interface InstallableApp {
  id: string
  scope: string
}

export interface PwaRoutes {
  path: () => string
  open: (path: string) => void
  apps: readonly InstallableApp[]
}

const currentApp = shallowRef('suite')
let installableApps: readonly InstallableApp[] = []
let loadedApp: string | null = null

export function pwaAppAt(path: string, apps: readonly InstallableApp[]): string {
  const app = apps.find(({ scope }) => path === scope || path.startsWith(`${scope}/`))
  return app?.id ?? 'suite'
}

export function pageLoadNeededFor(path: string): boolean {
  if (!loadedApp || !onIos() || standalone()) return false
  return pwaAppAt(path, installableApps) !== loadedApp
}

function standalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true)
  )
}

function onIos(): boolean {
  const { userAgent, maxTouchPoints } = navigator
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

export const PUSH_SERVICE_WORKER_URL = '/assets/suite/frontend/sw.js'
const PUSH_SERVICE_SCOPE = '/assets/suite/frontend/'

const PUSH_PROJECT = 'mail'

export const PUSH_OWNER_KEY = 'suite_push_owner'

type PushClient = InstanceType<typeof import('./frappe-push-notification').default>

function pushRelayURL(): string | null {
  return window.push_relay_server_url || null
}

async function registerPushServiceWorker(
  user: string | null,
  apps: string[],
): Promise<PushClient | null> {
  try {
    const relayURL = pushRelayURL()
    if (!relayURL || !('serviceWorker' in navigator)) return null

    const { default: FrappePushNotification } = await import('./frappe-push-notification')
    const client = new FrappePushNotification(PUSH_PROJECT, relayURL, apps)

    let url = PUSH_SERVICE_WORKER_URL
    let config: unknown
    try {
      config = await client.fetchWebConfig()
      url = `${url}?config=${encodeURIComponent(JSON.stringify(config))}`
    } catch (error) {
      console.error('Failed to fetch FCM config', error)
    }

    const registration = await navigator.serviceWorker.register(url, { type: 'module' })
    if (!config) return client
    await client.initialize(registration)
    await claimPushToken(client, user)
    if (client.isNotificationEnabled()) {
      await client
        .refreshToken()
        .catch((error) => console.error('Failed to refresh push token', error))
      await client.syncApps()
    }
    pushEnabled.value = client.isNotificationEnabled()
    return client
  } catch (error) {
    console.error('Failed to register service worker', error)
    return null
  }
}

async function claimPushToken(client: PushClient, user: string | null): Promise<void> {
  if (!client.isNotificationEnabled() || !user) return
  const owner = localStorage.getItem(PUSH_OWNER_KEY)
  if (owner && owner !== user) {
    await client.forgetToken()
    localStorage.removeItem(PUSH_OWNER_KEY)
    return
  }
  localStorage.setItem(PUSH_OWNER_KEY, user)
}

const PWA_METAS: Array<[name: string, content: string]> = [
  ['mobile-web-app-capable', 'yes'],
  ['apple-mobile-web-app-capable', 'yes'],
  ['apple-mobile-web-app-status-bar-style', 'black-translucent'],
]

export function setPwaTags(app = 'suite'): void {
  if (document.head.querySelector(`[data-pwa-app="${app}"]`)) return
  for (const tag of document.head.querySelectorAll('[data-pwa-app]')) tag.remove()

  const assets = `${import.meta.env.BASE_URL}pwa/${app}/`
  appendPwaTag(app, 'link', { rel: 'manifest', href: `${assets}manifest.webmanifest` })
  appendPwaTag(app, 'link', { rel: 'apple-touch-icon', href: `${assets}apple-icon-180.png` })
  for (const [name, content] of PWA_METAS) appendPwaTag(app, 'meta', { name, content })

  for (const { width: cssWidth, height: cssHeight, dpr } of SPLASH_DEVICES) {
    const device =
      `(device-width: ${cssWidth}px) and (device-height: ${cssHeight}px) and ` +
      `(-webkit-device-pixel-ratio: ${dpr})`
    const [width, height] = [cssWidth * dpr, cssHeight * dpr]
    appendPwaTag(app, 'link', {
      rel: 'apple-touch-startup-image',
      href: `${assets}splash/apple-splash-${width}-${height}.png`,
      media: `${device} and (orientation: portrait)`,
    })
    appendPwaTag(app, 'link', {
      rel: 'apple-touch-startup-image',
      href: `${assets}splash/apple-splash-${height}-${width}.png`,
      media: `${device} and (orientation: landscape)`,
    })
  }
}

function appendPwaTag(app: string, tag: 'link' | 'meta', attrs: Record<string, string>): void {
  const element = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value)
  element.dataset.pwaApp = app
  document.head.appendChild(element)
}
