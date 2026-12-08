import { computed, readonly, ref, shallowRef, watch } from 'vue'

import { toast } from '@/platform/feedback'
import type { Session } from '@/platform/session'
import { translate } from '@/platform/translation'

import type { PushApp } from './frappe-push-notification'
import { notificationPathIn, notificationTargetIn } from './notification'
import SPLASH_DEVICES from './splash-devices.json'

export type { PushApp } from './frappe-push-notification'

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
      if (pushClients || status !== 'authenticated') return
      pushClients = registerPushWorkers(session.user.value?.id ?? null)
    },
    { immediate: true },
  )
  followNotificationTaps(routes.open)
  session.onLogout(
    async () => {
      for (const push of (await pushClients) ?? []) await push.disableNotification()
      enabledApps.value = []
      localStorage.removeItem(PUSH_OWNER_KEY)
      localStorage.removeItem(PUSH_RESUME_KEY)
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
    for (const shown of await notificationsShown()) {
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
    return (await notificationsShown()).flatMap(
      (shown) => notificationPathIn(shown.data, window.location.origin) ?? [],
    )
  } catch {
    return []
  }
}

async function notificationsShown(): Promise<Notification[]> {
  const registrations = await navigator.serviceWorker.getRegistrations()
  return (await Promise.all(registrations.map((each) => each.getNotifications()))).flat()
}

let pushClients: Promise<PushClient[]> | null = null
let signedInUser: () => string | null = () => null
const startedApps = ref<readonly string[]>([])
const enabledApps = ref<readonly string[]>([])

function pushApps(): string[] {
  const app = launchedApp()
  if (standalone() && app !== 'suite') return [app]
  return installableApps.map((app) => app.id)
}

function chosenApps(app?: PushApp): string[] {
  return app ? [app] : pushApps()
}

function chosenClients(clients: readonly PushClient[], app?: PushApp): PushClient[] {
  const apps = chosenApps(app)
  return clients.filter((client) => apps.includes(client.projectName))
}

function noteEnabled(clients: readonly PushClient[]): void {
  startedApps.value = clients.map((client) => client.projectName)
  enabledApps.value = clients.flatMap((client) =>
    client.isNotificationEnabled() ? [client.projectName] : [],
  )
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

export function useDevicePush(app?: PushApp) {
  const available = computed(
    () => !!pushRelayURL() && 'Notification' in window && 'serviceWorker' in navigator,
  )
  const enabled = computed(() => {
    const chosen = chosenApps(app).filter((each) => startedApps.value.includes(each))
    return chosen.length > 0 && chosen.every((each) => enabledApps.value.includes(each))
  })
  const enable = async (): Promise<boolean> => {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return false
    const clients = (await pushClients) ?? []
    const chosen = chosenClients(clients, app)
    if (!chosen.length)
      throw new Error(translate('Notifications could not be set up on this device.'))
    let granted = true
    for (const push of chosen)
      granted = (await push.enableNotification()).permission_granted && granted
    noteEnabled(clients)
    const user = signedInUser()
    if (granted && user) localStorage.setItem(PUSH_OWNER_KEY, user)
    return granted
  }
  const disable = async () => {
    const clients = (await pushClients) ?? []
    const chosen = chosenClients(clients, app)
    for (const push of chosen) await push.disableNotification()
    stopResuming(chosenApps(app))
    noteEnabled(clients)
  }
  return { available, enabled, enable, disable }
}

export function useDevicePushSwitch(app?: PushApp) {
  const push = useDevicePush(app)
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

const PUSH_WORKER_URL = '/push-worker.js'
const RETIRED_PUSH_SCOPE = '/assets/suite/frontend/'
const RETIRED_TOKEN_KEY = 'firebase_token_mail'
const RETIRED_APPS_KEY = 'firebase_token_apps_mail'
const PUSH_APPS: readonly PushApp[] = ['mail', 'calendar']
const PUSH_RESUME_KEY = 'suite_push_resume'

export const PUSH_OWNER_KEY = 'suite_push_owner'

type PushClient = InstanceType<typeof import('./frappe-push-notification').default>

function pushRelayURL(): string | null {
  return window.push_relay_server_url || null
}

async function registerPushWorkers(user: string | null): Promise<PushClient[]> {
  try {
    const relayURL = pushRelayURL()
    if (!relayURL || !('serviceWorker' in navigator)) return []

    const { default: FrappePushNotification } = await import('./frappe-push-notification')
    const workers = installableApps.flatMap(({ id, scope }) => {
      const app = PUSH_APPS.find((each) => each === id)
      return app ? [{ scope, client: new FrappePushNotification(app, relayURL) }] : []
    })
    await retireSharedPushWorker(
      workers.map(({ client }) => client),
      user,
    )
    const started = await startPushWorkers(workers)
    await claimPushTokens(started, user)
    const resuming = resumingApps(user)
    for (const client of started) {
      if (client.isNotificationEnabled()) {
        await client
          .refreshToken()
          .catch((error) => console.error('Failed to refresh push token', error))
      } else if (resuming.includes(client.projectName)) {
        await client
          .enableNotification()
          .catch((error) => console.error('Failed to move push token', error))
      }
    }
    stopResuming(
      started
        .filter((client) => client.isNotificationEnabled())
        .map((client) => client.projectName),
    )
    noteEnabled(started)
    return started
  } catch (error) {
    console.error('Failed to register service worker', error)
    return []
  }
}

async function startPushWorkers(
  workers: ReadonlyArray<{ scope: string; client: PushClient }>,
): Promise<PushClient[]> {
  const firebaseApps = new Set<string>()
  const started: PushClient[] = []
  for (const { scope, client } of workers) {
    try {
      const config = await client.fetchWebConfig()
      if (firebaseApps.has(config.appId)) {
        console.error(
          `The ${client.projectName} relay project shares a Firebase app with another app`,
        )
        continue
      }
      firebaseApps.add(config.appId)
      const registration = await navigator.serviceWorker.register(
        `${PUSH_WORKER_URL}?config=${encodeURIComponent(JSON.stringify(config))}`,
        { scope, type: 'module', updateViaCache: 'none' },
      )
      await client.initialize(registration)
      started.push(client)
    } catch (error) {
      console.error(`Failed to start ${client.projectName} notifications`, error)
    }
  }
  return started
}

async function retireSharedPushWorker(
  clients: readonly PushClient[],
  user: string | null,
): Promise<void> {
  const scope = new URL(RETIRED_PUSH_SCOPE, window.location.origin).href
  const shared = (await navigator.serviceWorker.getRegistrations()).find(
    (registration) => registration.scope === scope,
  )
  if (!shared) return
  const token = localStorage.getItem(RETIRED_TOKEN_KEY)
  const apps = retiredApps()
  localStorage.removeItem(RETIRED_TOKEN_KEY)
  localStorage.removeItem(RETIRED_APPS_KEY)
  await shared.unregister()
  const owner = localStorage.getItem(PUSH_OWNER_KEY)
  if (!token || !user || (owner && owner !== user)) return
  if (apps.includes('mail'))
    await clients.find((client) => client.projectName === 'mail')?.unregisterTokenHandler(token)
  if (Notification.permission !== 'granted') return
  localStorage.setItem(PUSH_OWNER_KEY, user)
  localStorage.setItem(PUSH_RESUME_KEY, JSON.stringify(apps))
}

function resumingApps(user: string | null): PushApp[] {
  if (!user || localStorage.getItem(PUSH_OWNER_KEY) !== user) return []
  if (Notification.permission !== 'granted') return []
  try {
    const apps: unknown = JSON.parse(localStorage.getItem(PUSH_RESUME_KEY) ?? '[]')
    return Array.isArray(apps) ? PUSH_APPS.filter((app) => apps.includes(app)) : []
  } catch {
    return []
  }
}

function stopResuming(apps: readonly string[]): void {
  const left = resumingApps(signedInUser()).filter((app) => !apps.includes(app))
  if (left.length) localStorage.setItem(PUSH_RESUME_KEY, JSON.stringify(left))
  else localStorage.removeItem(PUSH_RESUME_KEY)
}

function retiredApps(): PushApp[] {
  try {
    const apps: unknown = JSON.parse(localStorage.getItem(RETIRED_APPS_KEY) ?? '["mail"]')
    return Array.isArray(apps) ? PUSH_APPS.filter((app) => apps.includes(app)) : ['mail']
  } catch {
    return ['mail']
  }
}

async function claimPushTokens(clients: readonly PushClient[], user: string | null): Promise<void> {
  const enabled = clients.filter((client) => client.isNotificationEnabled())
  if (!enabled.length || !user) return
  const owner = localStorage.getItem(PUSH_OWNER_KEY)
  if (owner && owner !== user) {
    for (const client of enabled) await client.forgetToken()
    localStorage.removeItem(PUSH_OWNER_KEY)
    localStorage.removeItem(PUSH_RESUME_KEY)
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
