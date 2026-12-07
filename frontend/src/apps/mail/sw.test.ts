import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('firebase/app', () => ({ initializeApp: vi.fn() }))
vi.mock('firebase/messaging/sw', () => ({ getMessaging: vi.fn() }))

const worker = vi.hoisted(() => {
  const shown: Array<[string, NotificationOptions]> = []
  return { listeners: new Map<string, (event: unknown) => void>(), shown }
})

beforeEach(async () => {
  vi.resetModules()
  worker.listeners.clear()
  worker.shown = []
  vi.stubGlobal('self', {
    location: new URL('https://suite.test/assets/suite/frontend/sw.js'),
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      worker.listeners.set(type, listener),
    registration: {
      showNotification: async (title: string, options: NotificationOptions) => {
        worker.shown.push([title, options])
      },
    },
    skipWaiting: () => {},
    clients: { claim: () => {} },
  })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  await import('./sw')
})

function push(message: unknown) {
  const waitedFor: Promise<unknown>[] = []
  const event = {
    data: { json: () => message },
    waitedFor,
    waitUntil(promise: Promise<unknown>) {
      this.waitedFor.push(promise)
    },
    stopped: false,
    stopImmediatePropagation() {
      this.stopped = true
    },
  }
  worker.listeners.get('push')!(event)
  return event
}

describe('a push reaching Mail’s worker', () => {
  it('shows a Suite push itself and keeps the push event open until it is shown', async () => {
    const event = push({
      data: { title: 'Ana', body: 'Lunch?', click_action: 'https://suite.test/mail/x' },
      fcmMessageId: 'm-1',
    })

    expect(event.waitedFor).toHaveLength(1)
    await Promise.all(event.waitedFor)
    expect(worker.shown).toEqual([['Ana', expect.objectContaining({ body: 'Lunch?', tag: 'm-1' })]])
    expect(event.stopped).toBe(true)
  })

  it('gives a second push for the same reminder its tag, so it replaces the first', async () => {
    const reminder = (fcmMessageId: string) =>
      push({ data: { title: 'Standup', body: 'Today at 3:00 PM', tag: 'alert-1' }, fcmMessageId })

    await Promise.all([...reminder('m-1').waitedFor, ...reminder('m-2').waitedFor])

    expect(worker.shown.map(([, options]) => options.tag)).toEqual(['alert-1', 'alert-1'])
  })

  it('leaves a push that is not a Suite push to Firebase', () => {
    const event = push({ notification: { title: 'From the console' } })

    expect(event.stopped).toBe(false)
    expect(event.waitedFor).toEqual([])
  })
})
