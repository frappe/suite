export interface PushPayload {
  messageId?: string
  data?: {
    title?: string
    body?: string
    notification_icon?: string
    click_action?: string | null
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
    },
  }
}

export function pushNotification(
  payload: PushPayload,
): [title: string, options: NotificationOptions] {
  const options: NotificationOptions = {
    body: payload.data?.body || '',
    badge: '/assets/suite/frontend/logo-96-96.png',
    data: { url: payload.data?.click_action || null },
  }
  if (payload.messageId) options.tag = payload.messageId
  if (payload.data?.notification_icon) options.icon = payload.data.notification_icon
  return [payload.data?.title || '', options]
}

export function isSuitePushNotification(data: unknown): boolean {
  return typeof data === 'object' && data !== null && 'url' in data
}

interface WindowClientLike {
  url: string
  focus(): Promise<unknown>
}

interface ClientsLike {
  matchAll(options: {
    type: 'window'
    includeUncontrolled: boolean
  }): Promise<readonly WindowClientLike[]>
  openWindow(url: string): Promise<unknown>
}

export async function openNotificationTarget(
  clients: ClientsLike,
  origin: string,
  data: unknown,
): Promise<void> {
  const target = data && typeof data === 'object' && 'url' in data ? data.url : undefined
  if (typeof target !== 'string' || !target) return
  const url = new URL(target, origin).href
  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true })
  const open = windows.find((client) => client.url === url)
  if (open) await open.focus()
  else await clients.openWindow(url)
}
