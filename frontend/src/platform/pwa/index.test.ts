import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { PUSH_OWNER_KEY } from '@/platform/pwa'
import { openNotificationTarget, pushNotification } from '@/platform/pwa/notification'
import type { SessionStatus } from '@/platform/session'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const tokenKey = (app: string) => `firebase_token_${app}`

const fcm = vi.hoisted(() => ({
  config: fromPartial<(app: string) => object | Error>(() => ({})),
  initialized: fromPartial<Array<[string, unknown]>>([]),
  calls: fromPartial<string[]>([]),
  refreshed: fromPartial<string[]>([]),
  relayRequests: fromPartial<string[]>([]),
}))
vi.mock('@/platform/pwa/frappe-push-notification', () => ({
  default: class {
    constructor(
      readonly projectName: string,
      readonly relayURL: string,
    ) {}
    get token() {
      return localStorage.getItem(`firebase_token_${this.projectName}`)
    }
    async refreshToken() {
      fcm.refreshed.push(`${this.projectName} ${this.token}`)
    }
    async fetchWebConfig() {
      fcm.relayRequests.push(
        `${this.relayURL}/api/method/notification_relay.api.get_config?project_name=${this.projectName}`,
      )
      const config = fcm.config(this.projectName)
      if (config instanceof Error) throw config
      return config
    }
    async initialize(registration: unknown) {
      fcm.initialized.push([this.projectName, registration])
    }
    isNotificationEnabled() {
      return this.token !== null
    }
    async disableNotification() {
      if (!this.isNotificationEnabled()) return
      fcm.calls.push(`unsubscribe ${this.token} from ${this.projectName}`)
      localStorage.removeItem(`firebase_token_${this.projectName}`)
    }
    async enableNotification() {
      localStorage.setItem(`firebase_token_${this.projectName}`, `token-${this.projectName}`)
      fcm.calls.push(`subscribe ${this.token} to ${this.projectName}`)
      return { permission_granted: true }
    }
    async forgetToken() {
      fcm.calls.push(`forget ${this.token}`)
      localStorage.removeItem(`firebase_token_${this.projectName}`)
    }
    async unregisterTokenHandler(token: string) {
      fcm.calls.push(`unsubscribe ${token} from ${this.projectName}`)
      return true
    }
  },
}))

const firebaseConfig = (app: string) => ({ projectId: 'suite-push', appId: `1:2:web:${app}` })
const workerURL = (app: string) =>
  `/push-worker.js?config=${encodeURIComponent(JSON.stringify(firebaseConfig(app)))}`

let register: ReturnType<typeof vi.fn>
let registrations: Array<{ scope: string; unregister?: () => Promise<boolean> }>
let workerMessages: Array<(event: MessageEvent) => void>
let showNotification: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.resetModules()
  document.head.innerHTML = ''
  localStorage.clear()
  sessionStorage.clear()
  fcm.config = firebaseConfig
  fcm.initialized = []
  fcm.calls = []
  fcm.refreshed = []
  fcm.relayRequests = []
  window.push_relay_server_url = 'https://relay.test'
  showNotification = vi.fn(async () => {})
  registrations = []
  register = vi.fn(async (_url: string, { scope }: { scope: string }) => ({
    scope: new URL(scope, window.location.origin).href,
    showNotification,
  }))
  workerMessages = []
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register,
      getRegistrations: async () => registrations,
      addEventListener: (type: string, listener: (event: MessageEvent) => void) => {
        if (type === 'message') workerMessages.push(listener)
      },
    },
  })
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker')
  Reflect.deleteProperty(window, 'push_relay_server_url')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function fakeSession(status: SessionStatus, user: string | null) {
  const signedIn: Array<() => unknown> = []
  return {
    status: ref<SessionStatus>(status),
    user: ref(
      user ? { id: user, email: user, fullName: user, avatar: null, timeZone: null } : null,
    ),
    onLogout(cleanup: () => unknown, options?: { whileSignedIn?: boolean }) {
      if (options?.whileSignedIn) signedIn.push(cleanup)
      return () => {}
    },
    async logout() {
      for (const cleanup of signedIn) await cleanup()
    },
  }
}

const APPS = [
  { id: 'mail', scope: '/mail' },
  { id: 'calendar', scope: '/calendar' },
]
const path = ref('/home')
const opened: string[] = []

async function install(status: SessionStatus, user: string | null = 'a@suite.test') {
  const { installPwa } = await import('@/platform/pwa')
  const session = fakeSession(status, user)
  opened.length = 0
  installPwa(session, { path: () => path.value, open: (to) => opened.push(to), apps: APPS })
  await settle()
  return session
}

const linked = (rel: string) =>
  [...document.head.querySelectorAll(`link[rel="${rel}"]`)].map((link) => link.getAttribute('href'))

function stubNotification(answer: NotificationPermission) {
  const requestPermission = vi.fn(async () => answer)
  vi.stubGlobal('Notification', { permission: 'default', requestPermission })
  return requestPermission
}

async function settle() {
  await nextTick()
  await vi.dynamicImportSettled()
  await new Promise((done) => setTimeout(done))
}

describe('Suite PWA', () => {
  it('links the Suite manifest outside the apps installed on their own', async () => {
    path.value = '/home'
    await install('guest')

    expect(linked('manifest')).toEqual(['/pwa/suite/manifest.webmanifest'])
    expect(linked('apple-touch-icon')).toEqual(['/pwa/suite/apple-icon-180.png'])
    expect(document.head.querySelector('meta[name="apple-mobile-web-app-capable"]')).not.toBeNull()
  })

  it("links an app's own manifest, icon and launch screens on its pages, and only its", async () => {
    path.value = '/mail/account/a/mailbox/inbox'
    await install('guest')
    expect(linked('manifest')).toEqual(['/pwa/mail/manifest.webmanifest'])
    expect(linked('apple-touch-icon')).toEqual(['/pwa/mail/apple-icon-180.png'])
    const launch = linked('apple-touch-startup-image')
    expect(launch.length).toBeGreaterThan(0)
    expect(launch.every((href) => href?.startsWith('/pwa/mail/splash/'))).toBe(true)

    path.value = '/calendar'
    await settle()
    expect(linked('manifest')).toEqual(['/pwa/calendar/manifest.webmanifest'])
    expect(linked('apple-touch-icon')).toEqual(['/pwa/calendar/apple-icon-180.png'])
    expect(document.head.querySelectorAll('meta[name="apple-mobile-web-app-capable"]').length).toBe(
      1,
    )

    path.value = '/files'
    await settle()
    expect(linked('manifest')).toEqual(['/pwa/suite/manifest.webmanifest'])
  })

  it('links only artwork that exists, for the Suite and each app', async () => {
    for (const app of ['suite', ...APPS.map(({ id }) => id)]) {
      path.value = app === 'suite' ? '/home' : `/${app}`
      document.head.innerHTML = ''
      vi.resetModules()
      await install('guest')
      for (const href of [...linked('apple-touch-icon'), ...linked('apple-touch-startup-image')]) {
        expect(existsSync(resolve(__dirname, `../../../public${href}`)), href!).toBe(true)
      }
    }
  })

  it("registers a push worker for each app at the app's own scope after sign-in, so Android names its notifications after the installed app", async () => {
    const session = await install('guest')
    expect(register).not.toHaveBeenCalled()

    session.status.value = 'authenticated'
    await settle()

    expect(register.mock.calls).toEqual([
      [workerURL('mail'), { scope: '/mail', type: 'module', updateViaCache: 'none' }],
      [workerURL('calendar'), { scope: '/calendar', type: 'module', updateViaCache: 'none' }],
    ])
    expect(fcm.relayRequests).toEqual([
      'https://relay.test/api/method/notification_relay.api.get_config?project_name=mail',
      'https://relay.test/api/method/notification_relay.api.get_config?project_name=calendar',
    ])
    expect(fcm.initialized).toEqual([
      ['mail', await register.mock.results[0]!.value],
      ['calendar', await register.mock.results[1]!.value],
    ])

    session.status.value = 'guest'
    await settle()
    session.status.value = 'authenticated'
    await settle()
    expect(register).toHaveBeenCalledTimes(2)
  })

  it("still starts Mail when Calendar's relay project fails, and turns on only what started", async () => {
    fcm.config = (app) => (app === 'calendar' ? new Error('no such project') : firebaseConfig(app))
    await install('authenticated')

    expect(register.mock.calls.map(([, options]) => options.scope)).toEqual(['/mail'])
    const { useDevicePush } = await import('@/platform/pwa')
    expect(await useDevicePush().enable()).toBe(true)
    expect(fcm.calls).toEqual(['subscribe token-mail to mail'])
  })

  it('turns on and off only the app whose switch is used, even in a tab that serves both', async () => {
    await install('authenticated')
    const { useDevicePush } = await import('@/platform/pwa')
    const mail = useDevicePush('mail')
    const calendar = useDevicePush('calendar')

    expect(await calendar.enable()).toBe(true)
    expect([mail.enabled.value, calendar.enabled.value]).toEqual([false, true])

    await mail.enable()
    await calendar.disable()
    expect([mail.enabled.value, calendar.enabled.value]).toEqual([true, false])
    expect(fcm.calls).toEqual([
      'subscribe token-calendar to calendar',
      'subscribe token-mail to mail',
      'unsubscribe token-calendar from calendar',
    ])
  })

  it('starts no second app on a Firebase app another app holds, which would revoke its token', async () => {
    fcm.config = () => firebaseConfig('shared')
    await install('authenticated')

    expect(fcm.initialized.map(([app]) => app)).toEqual(['mail'])
  })

  it.each([
    ['the site config has no relay', ''],
    ['the page has no boot, as on the Vite dev server', undefined],
  ])('asks no relay for push config and registers no worker when %s', async (_, relayURL) => {
    window.push_relay_server_url = relayURL
    await install('authenticated')

    expect(fcm.relayRequests).toEqual([])
    expect(register).not.toHaveBeenCalled()
    expect(console.error).not.toHaveBeenCalled()
  })

  it('renews the token of each app already notified each time the app starts, and starts none for the rest', async () => {
    localStorage.setItem(tokenKey('mail'), 'token-a')
    await install('authenticated')

    expect(fcm.refreshed).toEqual(['mail token-a'])
  })

  it('drops every push token on logout, so the next user in this browser gets none of the mail', async () => {
    localStorage.setItem(tokenKey('mail'), 'token-a')
    localStorage.setItem(tokenKey('calendar'), 'token-b')
    const session = await install('authenticated', 'a@suite.test')

    await session.logout()

    expect(fcm.calls).toEqual([
      'unsubscribe token-a from mail',
      'unsubscribe token-b from calendar',
    ])
    expect(localStorage.getItem(tokenKey('mail'))).toBeNull()
    expect(localStorage.getItem(tokenKey('calendar'))).toBeNull()
  })

  it.each([
    ['a browser tab', '/home', false, ['mail', 'calendar']],
    ['the one Suite app', '/suite/start', true, ['mail', 'calendar']],
    ['the installed Calendar app', '/calendar', true, ['calendar']],
  ])('turns on notifications in %s for its apps', async (_, start, installed, apps) => {
    if (installed)
      Object.defineProperty(navigator, 'standalone', { configurable: true, value: true })
    try {
      path.value = start
      await install('authenticated', 'a@suite.test')
      const { useDevicePush } = await import('@/platform/pwa')
      const push = useDevicePush()

      expect(await push.enable()).toBe(true)
      expect(push.enabled.value).toBe(true)
      expect(fcm.calls).toEqual(apps.map((app) => `subscribe token-${app} to ${app}`))

      fcm.calls = []
      await push.disable()
      expect(push.enabled.value).toBe(false)
      expect(fcm.calls).toEqual(apps.map((app) => `unsubscribe token-${app} from ${app}`))
    } finally {
      Reflect.deleteProperty(navigator, 'standalone')
      path.value = '/home'
    }
  })

  it('moves a device notified through the shared worker to a worker per app, without asking again', async () => {
    const unregister = vi.fn(async () => true)
    registrations = [{ scope: `${window.location.origin}/assets/suite/frontend/`, unregister }]
    localStorage.setItem(tokenKey('mail'), 'token-shared')
    localStorage.setItem('firebase_token_apps_mail', '["mail","calendar"]')
    localStorage.setItem(PUSH_OWNER_KEY, 'a@suite.test')

    await install('authenticated', 'a@suite.test')

    expect(unregister).toHaveBeenCalled()
    expect(fcm.calls).toEqual([
      'unsubscribe token-shared from mail',
      'subscribe token-mail to mail',
      'subscribe token-calendar to calendar',
    ])
    expect(localStorage.getItem('firebase_token_apps_mail')).toBeNull()
    const { useDevicePush } = await import('@/platform/pwa')
    expect(useDevicePush().enabled.value).toBe(true)
  })

  it.each([
    [
      'turns on an app the move could not start once it starts',
      false,
      ['subscribe token-calendar to calendar'],
    ],
    ['leaves it off when notifications were turned off before then', true, []],
  ])('%s', async (_, turnedOff, calls) => {
    registrations = [
      { scope: `${window.location.origin}/assets/suite/frontend/`, unregister: async () => true },
    ]
    localStorage.setItem(tokenKey('mail'), 'token-shared')
    localStorage.setItem('firebase_token_apps_mail', '["mail","calendar"]')
    localStorage.setItem(PUSH_OWNER_KEY, 'a@suite.test')
    fcm.config = (app) => (app === 'calendar' ? new Error('no such project') : firebaseConfig(app))
    await install('authenticated', 'a@suite.test')
    expect(fcm.calls).toEqual([
      'unsubscribe token-shared from mail',
      'subscribe token-mail to mail',
    ])
    if (turnedOff) await (await import('@/platform/pwa')).useDevicePush().disable()

    registrations = []
    fcm.calls = []
    fcm.config = firebaseConfig
    vi.resetModules()
    await install('authenticated', 'a@suite.test')
    expect(fcm.calls).toEqual(calls)
  })

  it("drops another user's tokens at sign-in when the logout did not go through the platform", async () => {
    localStorage.setItem(tokenKey('mail'), 'token-a')
    localStorage.setItem(tokenKey('calendar'), 'token-b')
    await install('authenticated', 'a@suite.test')
    expect(fcm.calls).toEqual([])

    vi.resetModules()
    await install('authenticated', 'b@suite.test')

    expect(fcm.calls).toEqual(['forget token-a', 'forget token-b'])
    expect(localStorage.getItem(tokenKey('mail'))).toBeNull()
  })

  it('asks for permission from the tap, before the push workers are ready', async () => {
    const requestPermission = stubNotification('granted')
    let ready!: () => void
    const registered = new Promise((resolve) => {
      ready = () => resolve({ scope: 'http://suite.test/mail', showNotification })
    })
    register.mockImplementation(() => registered)
    await install('authenticated', 'a@suite.test')
    const { useDevicePush } = await import('@/platform/pwa')

    const turningOn = useDevicePush().enable()
    expect(requestPermission).toHaveBeenCalled()
    ready()
    expect(await turningOn).toBe(true)
  })

  it('says the browser refused only when it did, and a failed setup as that', async () => {
    stubNotification('denied')
    await install('authenticated', 'a@suite.test')
    const { useDevicePush } = await import('@/platform/pwa')
    expect(await useDevicePush().enable()).toBe(false)

    vi.resetModules()
    stubNotification('granted')
    register.mockRejectedValue(new Error('no worker'))
    await install('authenticated', 'a@suite.test')
    const fresh = await import('@/platform/pwa')
    await expect(fresh.useDevicePush().enable()).rejects.toThrow(
      'Notifications could not be set up on this device.',
    )
  })

  it('drops the tokens turned on in this browser when the next user signs in', async () => {
    stubNotification('granted')
    await install('authenticated', 'a@suite.test')
    const { useDevicePush } = await import('@/platform/pwa')
    expect(await useDevicePush().enable()).toBe(true)

    vi.resetModules()
    fcm.calls = []
    await install('authenticated', 'b@suite.test')

    expect(fcm.calls).toEqual(['forget token-mail', 'forget token-calendar'])
    expect(localStorage.getItem(tokenKey('mail'))).toBeNull()
  })

  it.each([
    ['mail', 'Frappe Mail'],
    ['calendar', 'Frappe Calendar'],
  ])('ships %s a manifest of its own, kept to its own pages', (app, name) => {
    const dir = resolve(__dirname, `../../../public/pwa/${app}`)
    const manifest = fromPartial<
      {
        icons: Array<{ src: string }>
      } & Record<string, unknown>
    >(JSON.parse(readFileSync(`${dir}/manifest.webmanifest`, 'utf8')))

    expect(manifest).toMatchObject({
      id: `/${app}`,
      name,
      start_url: `/${app}`,
      scope: `/${app}`,
      display: 'standalone',
      handle_links: 'preferred',
    })
    expect(manifest.icons.length).toBeGreaterThan(0)
    for (const icon of manifest.icons) expect(existsSync(`${dir}/${icon.src}`), icon.src).toBe(true)
  })

  it('ships a manifest with the id /suite and the same start URL and scope', () => {
    const manifest = fromPartial<Record<string, unknown>>(
      JSON.parse(
        readFileSync(resolve(__dirname, '../../../public/pwa/suite/manifest.webmanifest'), 'utf8'),
      ),
    )

    expect(manifest).toMatchObject({
      id: '/suite',
      start_url: '/suite/start',
      scope: '/',
      name: 'Frappe Suite',
    })
  })
})

describe('moving between apps on an iPhone', () => {
  const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  const PIXEL =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36'

  const loadAt = async (at: string, userAgent: string, standalone = false) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone })
    path.value = at
    await install('guest')
    return (await import('@/platform/pwa')).pageLoadNeededFor
  }
  afterEach(() => Reflect.deleteProperty(navigator, 'standalone'))

  it('loads the page afresh when the browser would install another app', async () => {
    const needed = await loadAt('/home', IPHONE)
    expect(needed('/mail/account/a/mailbox/inbox')).toBe(true)
    expect(needed('/calendar')).toBe(true)
    expect(needed('/drive')).toBe(false)
  })

  it('stays in place inside the app the page loaded in', async () => {
    const needed = await loadAt('/mail', IPHONE)
    expect(needed('/mail/account/a/mailbox/sent')).toBe(false)
    expect(needed('/home')).toBe(true)
  })

  it('stays in place where the browser follows the link, or in an installed app', async () => {
    expect((await loadAt('/home', PIXEL))('/mail')).toBe(false)
    vi.resetModules()
    document.head.innerHTML = ''
    expect((await loadAt('/home', IPHONE, true))('/mail')).toBe(false)
  })
})

describe('push notification click', () => {
  const origin = 'https://suite.test'
  const target = `${origin}/mail/account/a/mailbox/inbox/t1`

  const page = (url: string, answers = true) => {
    const asked: unknown[] = []
    return {
      url,
      asked,
      focus: vi.fn(async () => {}),
      postMessage(message: unknown, [port]: Transferable[]) {
        asked.push(message)
        if (answers && port instanceof MessagePort) port.postMessage('moving')
      },
    }
  }
  type Page = ReturnType<typeof page>
  const browser = (windows: Page[], opens: (url: string) => Page | null = () => null) => {
    const clients = {
      windows,
      matchAll: vi.fn(async () => clients.windows),
      openWindow: vi.fn(async (url: string) => opens(url)),
    }
    return clients
  }
  const asksToShow = (url: string) => expect.objectContaining({ url })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('gives every browser the target in the notification data, not only Chrome', () => {
    const [, options] = pushNotification({
      data: { title: 'New mail', click_action: '/mail/inbox' },
    })
    expect(options.data).toEqual({ url: '/mail/inbox' })
  })

  it('marks a push with its own app’s badge, from a file the build ships', () => {
    const badge = (link: string) =>
      pushNotification({ data: { title: 'Ana', click_action: link } })[1].badge
    const served = '/assets/suite/frontend'
    const mail = `${served}/pwa/mail/badge-96.png`
    const calendar = `${served}/pwa/calendar/badge-96.png`

    expect(badge(`${origin}/mail/account/ih/mailbox/inbox/t1`)).toBe(mail)
    expect(badge(`${origin}/calendar/account/ih/day/2026/11/30`)).toBe(calendar)
    for (const href of [mail, calendar]) {
      const shipped = resolve(__dirname, `../../../public${href.slice(served.length)}`)
      expect(existsSync(shipped), href).toBe(true)
    }
  })

  it('brings forward a window that already shows the target', async () => {
    const clients = browser([page(`${origin}/home`), page(target)])
    await openNotificationTarget(clients, origin, { url: target })
    expect(clients.windows[1]!.focus).toHaveBeenCalled()
    expect(clients.windows[1]!.asked).toEqual([])
    expect(clients.openWindow).not.toHaveBeenCalled()
  })

  it('moves the Suite window in use to the target instead of opening the app again', async () => {
    const clients = browser([page(`${origin}/mail/inbox`), page(`${origin}/calendar`)])
    await openNotificationTarget(clients, origin, { url: target })
    expect(clients.windows[0]!.focus).toHaveBeenCalled()
    expect(clients.windows[0]!.asked).toEqual([asksToShow(target)])
    expect(clients.openWindow).not.toHaveBeenCalled()
  })

  it('opens the target when the only window open is not a Suite page', async () => {
    const clients = browser([page(`${origin}/app/todo`, false)], (url) => page(url))
    const done = openNotificationTarget(clients, origin, { url: target })
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(clients.openWindow).toHaveBeenCalledWith(target)
  })

  it('opens the target when no window is open', async () => {
    const clients = browser([], (url) => page(url))
    await openNotificationTarget(clients, origin, { url: target })
    expect(clients.openWindow).toHaveBeenCalledWith(target)
  })

  it('moves an app the browser opened at its start page to the target once it loads', async () => {
    const clients = browser([])
    const done = openNotificationTarget(clients, origin, { url: target })
    await vi.advanceTimersByTimeAsync(2000)
    const started = page(`${origin}/mail`)
    clients.windows = [started]
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(started.asked).toEqual([asksToShow(target)])
  })

  it('moves the page to the target a tapped notification asks for, once per tap', async () => {
    vi.useRealTimers()
    await install('authenticated')
    const { onNotificationOpened } = await import('@/platform/pwa')
    const told: string[] = []
    onNotificationOpened((path) => told.push(path))
    const answers: unknown[] = []
    const ask = (url: string, id: string) => {
      const data = { type: 'suite:open-notification-target', id, url }
      const port = { postMessage: (answer: unknown) => answers.push(answer) }
      for (const listener of workerMessages)
        listener(fromPartial<MessageEvent>({ data, ports: [fromPartial<MessagePort>(port)] }))
    }
    const path = '/mail/account/a/mailbox/inbox/t1'

    ask(`${window.location.origin}${path}?x=1`, 'tap-1')
    ask(`${window.location.origin}${path}?x=1`, 'tap-1')
    ask(`https://elsewhere.test${path}`, 'tap-2')

    expect(opened).toEqual([`${path}?x=1`])
    expect(told).toEqual([`${path}?x=1`])
    expect(answers).toHaveLength(2)
  })
})

describe('closing notifications once read', () => {
  function showing(...urls: string[]) {
    const shown = urls.map((url) => ({ data: { url }, close: vi.fn() }))
    Object.assign(navigator.serviceWorker, {
      getRegistrations: async () => [
        { getNotifications: async () => shown.slice(0, 1) },
        { getNotifications: async () => shown.slice(1) },
      ],
    })
    return shown
  }

  it('closes the notifications of this site that point to a page read here', async () => {
    const { closeNotifications } = await import('@/platform/pwa')
    const origin = window.location.origin
    const [read, unread, elsewhere] = showing(
      `${origin}/mail/account/a/mailbox/inbox/t1`,
      `${origin}/mail/account/a/mailbox/inbox/t2`,
      'https://elsewhere.test/mail/account/a/mailbox/inbox/t1',
    )

    await closeNotifications((path) => path.endsWith('/t1'))

    expect(read!.close).toHaveBeenCalled()
    expect(unread!.close).not.toHaveBeenCalled()
    expect(elsewhere!.close).not.toHaveBeenCalled()
  })
})
