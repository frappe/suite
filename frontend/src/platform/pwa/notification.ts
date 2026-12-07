import { randomId } from '@/platform/random-id'

export interface PushPayload {
  messageId?: string
  data?: {
    title?: string
    body?: string
    notification_icon?: string
    click_action?: string | null
    tag?: string
  }
}

export function suitePush(message: unknown): PushPayload | null {
  if (typeof message !== 'object' || message === null || !('data' in message)) return null
  const { data } = message
  if (typeof data !== 'object' || data === null || !('title' in data)) return null
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined)
  return {
    messageId: 'fcmMessageId' in message ? text(message.fcmMessageId) : undefined,
    data: {
      title: text(data.title),
      body: 'body' in data ? text(data.body) : undefined,
      notification_icon: 'notification_icon' in data ? text(data.notification_icon) : undefined,
      click_action: 'click_action' in data ? text(data.click_action) : undefined,
      tag: 'tag' in data ? text(data.tag) : undefined,
    },
  }
}

const MAIL_BADGE = '/assets/suite/frontend/pwa/mail/badge-96.png'
const CALENDAR_BADGE = '/assets/suite/frontend/pwa/calendar/badge-96.png'

function badgeFor(link: string | null | undefined): string {
  const path = link ? new URL(link, 'https://suite.invalid').pathname : ''
  return path === '/calendar' || path.startsWith('/calendar/') ? CALENDAR_BADGE : MAIL_BADGE
}

export function pushNotification(
  payload: PushPayload,
): [title: string, options: NotificationOptions] {
  const options: NotificationOptions = {
    body: payload.data?.body || '',
    badge: badgeFor(payload.data?.click_action),
    data: { url: payload.data?.click_action || null },
  }
  const tag = payload.data?.tag || payload.messageId
  if (tag) options.tag = tag
  if (payload.data?.notification_icon) options.icon = payload.data.notification_icon
  return [payload.data?.title || '', options]
}

export function isSuitePushNotification(data: unknown): boolean {
  return typeof data === 'object' && data !== null && 'url' in data
}

interface WindowClientLike {
  url: string
  focus(): Promise<unknown>
  postMessage(message: unknown, transfer: Transferable[]): void
}

interface ClientsLike {
  matchAll(options: {
    type: 'window'
    includeUncontrolled: boolean
  }): Promise<readonly WindowClientLike[]>
  openWindow(url: string): Promise<unknown>
}

export const PAGE_ANSWER_MS = 1000
export const APP_START_MS = 20_000

export async function openNotificationTarget(
  clients: ClientsLike,
  origin: string,
  data: unknown,
): Promise<void> {
  const target = data && typeof data === 'object' && 'url' in data ? data.url : undefined
  if (typeof target !== 'string' || !target) return
  const url = new URL(target, origin).href
  const message: NotificationTargetMessage = { type: OPEN_TARGET, id: randomId(), url }

  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true })
  const open = windows.find((client) => client.url === url)
  if (open) {
    await open.focus()
    return
  }
  const last = windows[0]
  if (last) {
    await last.focus().catch(() => {})
    if (await pageMoves(last, message)) return
  }

  if (await clients.openWindow(url)) return
  const deadline = Date.now() + APP_START_MS
  while (Date.now() < deadline) {
    const started = await clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const page of started) if (await pageMoves(page, message)) return
    if (!started.length) await wait(PAGE_ANSWER_MS / 4)
  }
}

function pageMoves(page: WindowClientLike, message: NotificationTargetMessage): Promise<boolean> {
  const { port1, port2 } = new MessageChannel()
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), PAGE_ANSWER_MS)
    port1.onmessage = () => {
      clearTimeout(timer)
      resolve(true)
    }
    page.postMessage(message, [port2])
  }).finally(() => port1.close())
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const OPEN_TARGET = 'suite:open-notification-target'

interface NotificationTargetMessage {
  type: typeof OPEN_TARGET
  id: string
  url: string
}

export function notificationTargetIn(
  message: unknown,
  origin: string,
): { id: string; path: string } | null {
  if (typeof message !== 'object' || message === null) return null
  if (!('type' in message) || message.type !== OPEN_TARGET) return null
  if (!('id' in message) || typeof message.id !== 'string') return null
  if (!('url' in message)) return null
  const path = pathOnSite(message.url, origin)
  return path === null ? null : { id: message.id, path }
}

export function notificationPathIn(data: unknown, origin: string): string | null {
  if (typeof data !== 'object' || data === null || !('url' in data)) return null
  return pathOnSite(data.url, origin)
}

function pathOnSite(target: unknown, origin: string): string | null {
  if (typeof target !== 'string' || !target) return null
  const url = new URL(target, origin)
  if (url.origin !== origin) return null
  return `${url.pathname}${url.search}${url.hash}`
}
