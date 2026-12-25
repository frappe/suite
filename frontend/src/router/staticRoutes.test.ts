import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { START_LOCATION, type RouteLocationNormalized, type RouteRecordRaw } from 'vue-router'

import { rememberUse } from '@/platform/recent-use'
import type { SessionUser } from '@/platform/session'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const state = vi.hoisted(() => {
  window.suite_is_onboarded = true
  window.suite_can_onboard = false
  return {
    status: fromPartial<'guest' | 'authenticated'>('authenticated'),
    user: fromPartial<SessionUser | null>(null),
    jmap: true,
    member: true,
    remembered: fromPartial<[token: string, node: string][]>([]),
  }
})

vi.mock('@/platform/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/platform/session')>()
  const session = {
    status: {
      get value() {
        return state.status
      },
    },
    user: {
      get value() {
        return state.user
      },
    },
    capabilities: {
      get value() {
        return { jmap: state.jmap, systemManager: true, member: state.member }
      },
    },
    login: async () => {},
    logout: async () => {},
    refresh: async () => {},
    onLogout: () => () => {},
  }
  return { ...actual, useSession: () => session }
})

vi.mock('@/apps/drive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/drive')>()),
  rememberDriveLink: (token: string, node: string) => state.remembered.push([token, node]),
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('@/platform/testing/frappe-ui-shell')).withShellComponents(importOriginal),
)

const { default: router, preloadPage } = await import('./index')
const { findArea } = await import('@/composition/appRegistry')

async function settle(path: string, target = router): Promise<RouteLocationNormalized | undefined> {
  let settled: RouteLocationNormalized | undefined
  const remove = target.beforeEach((to) => {
    settled = to
    return false
  })
  try {
    await target.push(path)
  } finally {
    remove()
  }
  return settled
}

describe('first page preload', () => {
  afterEach(() => {
    state.status = 'authenticated'
    state.jmap = true
    state.member = true
    vi.restoreAllMocks()
  })

  it('fetches the code of the page opened once per area, and nothing for a path outside an area', async () => {
    const recent = vi.fn(async () => ({ default: {} }))
    const myFiles = vi.fn(async () => ({ default: {} }))
    const files = findArea('files')!
    const loadRoutes = vi.spyOn(files, 'loadRoutes').mockResolvedValue(
      fromPartial<Awaited<ReturnType<typeof files.loadRoutes>>>({
        routes: [
          { path: '', component: myFiles },
          { path: 'recent', component: recent },
        ],
      }),
    )

    preloadPage('/drive/recent')
    preloadPage('/drive/recent')
    await vi.waitFor(() => expect(recent).toHaveBeenCalled())
    expect(loadRoutes).toHaveBeenCalledTimes(1)
    expect(myFiles).not.toHaveBeenCalled()

    loadRoutes.mockClear()
    preloadPage('/no/such/page')
    expect(loadRoutes).not.toHaveBeenCalled()
  })

  it('fetches the page again on the next hover after its code failed to load', async () => {
    const home = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: {} })
    const meet = findArea('meet')!
    vi.spyOn(meet, 'loadRoutes').mockResolvedValue(
      fromPartial<Awaited<ReturnType<typeof meet.loadRoutes>>>({
        routes: [{ path: '', component: home }],
      }),
    )

    preloadPage('/meet')
    await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve))

    preloadPage('/meet')
    await vi.waitFor(() => expect(home).toHaveBeenCalledTimes(2))
  })

  it('warms every area the user can access on idle, the ones this browser used lately first', async () => {
    vi.resetModules()
    state.jmap = false
    const freshRouter = await import('./index')
    const freshRegistry = await import('@/composition/appRegistry')

    const idleQueue: IdleRequestCallback[] = []
    vi.stubGlobal('requestIdleCallback', (cb: IdleRequestCallback) => {
      idleQueue.push(cb)
      return idleQueue.length
    })

    const spies = new Map(
      freshRegistry.areaDefinitions.map((area) => [
        area.id,
        vi.spyOn(area, 'loadRoutes').mockResolvedValue({ routes: [] }),
      ]),
    )

    freshRouter.preloadPage('/calendar')
    expect(spies.get('calendar')).not.toHaveBeenCalled()

    for (const area of ['meet', 'mail']) rememberUse(`area:${area}`)
    freshRouter.preloadAvailableAreas()
    while (idleQueue.length > 0) {
      const next = idleQueue.shift()!
      next({ didTimeout: false, timeRemaining: () => 50 })
    }

    expect(spies.get('home')).toHaveBeenCalledTimes(1)
    expect(spies.get('files')).toHaveBeenCalledTimes(1)
    expect(spies.get('meet')).toHaveBeenCalledTimes(1)
    const [meetTurn] = spies.get('meet')!.mock.invocationCallOrder
    const [homeTurn] = spies.get('home')!.mock.invocationCallOrder
    expect(meetTurn).toBeLessThan(homeTurn)
    expect(spies.get('mail')).not.toHaveBeenCalled()
    expect(spies.get('calendar')).not.toHaveBeenCalled()
    expect(spies.get('people')).not.toHaveBeenCalled()

    vi.unstubAllGlobals()
    freshRouter.default.options.history.destroy()
  })
})

describe('suite route table', () => {
  let coldRouter: typeof router | undefined

  async function startCold() {
    vi.resetModules()
    coldRouter = (await import('./index')).default
    expect(coldRouter.currentRoute.value).toBe(START_LOCATION)
    return coldRouter
  }

  afterEach(() => {
    coldRouter?.options.history.destroy()
    coldRouter = undefined
    vi.restoreAllMocks()
    state.status = 'authenticated'
    state.user = null
    state.jmap = true
    state.member = true
  })

  it.each([
    ['/drive', 'files'],
    ['/drive/f/node-1/slug', 'files'],
    ['/mail/login', 'mail'],
    ['/calendar', 'calendar'],
    ['/meet/room-1', 'meet'],
  ])('holds %s for the %s area before any navigation', (path, area) => {
    const resolved = router.resolve(path)
    expect(resolved.name).not.toBe('not-found')
    expect(resolved.meta.area).toBe(area)
  })

  it.each([
    ['/drive', 'files'],
    ['/calendar', 'calendar-root-shortcut'],
    ['/meet', 'meet-home'],
  ])('settles %s on its own route once the area loads', async (path, name) => {
    expect((await settle(path))?.name).toBe(name)
  })

  it.each([
    ['/people', '/contacts'],
    [
      '/people/account/maya%40example.com/contacts/contact-1?view=card&q=a%26b#a%20b',
      '/contacts/account/maya%40example.com/contacts/contact-1?view=card&q=a%26b#a%20b',
    ],
    ['/People/address-books/', '/contacts/address-books/'],
    ['/mail/account/a%2Fb/contacts/c%23d', '/contacts/account/a%2Fb/contacts/c%23d'],
  ])('sends the old People link %s to %s', async (old, contacts) => {
    expect((await settle(old))?.fullPath).toBe(contacts)
  })

  it('finds no page for an old Drive path the redirect table does not know', () => {
    expect(router.resolve('/drive/favourites').name).toBe('not-found')
  })

  it.each([
    '/meet/demo',
    '/mail/login',
    '/join/request-key',
    '/book/onboarding-call',
    '/book/onboarding-call/eyJiIjoiYWJjIn0.c2lnbmF0dXJl',
  ])('lets a guest reach %s without a login redirect', async (path) => {
    state.status = 'guest'
    const settled = await settle(path)
    expect(settled?.path).toBe(path)
    expect(settled?.meta.allowGuest).toBe(true)
  })

  it('lets a Suite Guest join a meeting by link but not open Meet itself', async () => {
    state.member = false
    const cold = await startCold()
    expect((await settle('/meet', cold))?.name).toBe('area-placeholder-meet')
    expect((await settle('/meet/demo', cold))?.name).toBe('meet-meeting')
  })

  it.each(['suite-start', 'suite-root', 'suite-launcher'])('sends %s to Home', (name) => {
    expect(redirectOf(router, name)).toBe('/home')
  })

  it('keeps Calendar on its entry route without a Mail account and opens the other areas', async () => {
    state.user = fromPartial<SessionUser>({ setup_required: true })
    state.jmap = false
    const target = await startCold()

    expect((await settle('/calendar', target))?.name).toBe('area-placeholder-calendar')
    expect((await settle('/drive', target))?.name).toBe('files')
    expect((await settle('/d/doc-1', target))?.path).toBe('/d/doc-1')
    expect((await settle('/suite/welcome', target))?.path).toBe('/home')
  })

  it('loads a shared folder for a guest on first navigation and asks for login on My files', async () => {
    state.status = 'guest'
    const target = await startCold()
    const path = '/drive/f/node-1/plans'
    expect(target.resolve(path).name).toBe('area-placeholder-files-folder')
    const folder = await settle(path, target)
    expect([folder?.name, folder?.meta.allowGuest]).toEqual(['files-folder', true])

    const location = { ...window.location }
    vi.spyOn(window, 'location', 'get').mockReturnValue(location)
    expect(await settle('/drive', target)).toBeUndefined()
    expect(location.href).toBe('/login?redirect-to=%2Fdrive')
  })

  it.each([
    ['needs_welcome', '/d/doc-1'],
    ['must_change_password', '/suite/welcome'],
  ])(
    'applies the Welcome, invitation, and document rules for %s',
    async (requiredStep, documentDestination) => {
      state.user = fromPartial<SessionUser>({ [requiredStep]: true })

      expect((await settle('/home'))?.path).toBe('/suite/welcome')
      expect((await settle('/suite/welcome'))?.path).toBe('/suite/welcome')
      expect((await settle('/join/request-key'))?.path).toBe('/join/request-key')
      expect((await settle('/d/doc-1'))?.path).toBe(documentDestination)
    },
  )
})

describe('switching to an area whose code has not loaded', () => {
  let cold: Awaited<typeof import('./index')> | undefined
  let unmount: (() => void) | undefined

  afterEach(() => {
    unmount?.()
    unmount = undefined
    cold?.default.options.history.destroy()
    cold = undefined
    vi.restoreAllMocks()
    state.status = 'authenticated'
  })

  async function startAtHome() {
    const started = await startCold()
    await started.router.push('/home')
    return started
  }

  async function startCold() {
    vi.resetModules()
    cold = await import('./index')
    const router = cold.default
    const registry = await import('@/composition/appRegistry')
    vi.spyOn(registry.findArea('home')!, 'loadRoutes').mockResolvedValue({
      routes: [{ path: '', name: 'home', component: { render: () => null } }],
    })
    const loading = (
      id: string,
      routes: RouteRecordRaw[] = [{ path: '', name: id, component: {} }],
    ) => {
      let finish: (failure?: Error) => void = () => {}
      const loadRoutes = vi.spyOn(registry.findArea(id)!, 'loadRoutes').mockReturnValue(
        new Promise((resolve, reject) => {
          finish = (failure) => (failure ? reject(failure) : resolve({ routes }))
        }),
      )
      return { finish: (failure?: Error) => finish(failure), loadRoutes }
    }
    const hold = (path: string) => {
      let release: () => void = () => {}
      const held = new Promise<boolean>((resolve) => (release = () => resolve(true)))
      router.beforeEach((to) => (to.path === path ? held : true))
      return () => release()
    }
    const landed = () => {
      const names: unknown[] = []
      router.afterEach((to, _from, failure) => {
        if (!failure) names.push(to.name)
      })
      return names
    }
    return { router, pendingArea: cold.pendingArea, loading, hold, landed }
  }

  const flush = () => new Promise((resolve) => setTimeout(resolve))

  async function mountShell(router: Awaited<typeof import('./index')>['default']) {
    const [{ DesktopShell }, { RouterView }, { createPinia }, { AreaSidebarTarget }] =
      await Promise.all([
        import('frappe-ui'),
        import('vue-router'),
        import('pinia'),
        import('@/platform/area-sidebar'),
      ])
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp({
      render: () =>
        h(
          DesktopShell,
          { scroll: false },
          { sidebar: () => h(AreaSidebarTarget), default: () => h(RouterView) },
        ),
    })
    app.use(createPinia())
    app.use(router)
    app.mount(root)
    unmount = () => {
      app.unmount()
      root.remove()
    }
    return root
  }

  it('waits for the area code on the first navigation of a page load and lands on the real route', async () => {
    const { router, loading, landed } = await startCold()
    const files = loading('files')
    const names = landed()

    const opening = router.push('/drive')
    await vi.waitFor(() => expect(files.loadRoutes).toHaveBeenCalled())
    await flush()
    expect(router.currentRoute.value).toBe(START_LOCATION)

    files.finish()
    await opening
    expect(names).toEqual(['files'])
  })

  it('waits for the area code before a guest lands so the real route decides guest access', async () => {
    const { router, loading, landed } = await startAtHome()
    state.status = 'guest'
    const files = loading('files', [
      { path: 'f/:node/:slug?', name: 'files-folder', component: {}, meta: { allowGuest: true } },
    ])
    const names = landed()

    const opening = router.push('/drive/f/node-1/plans')
    await vi.waitFor(() => expect(files.loadRoutes).toHaveBeenCalled())
    await flush()
    expect(router.currentRoute.value.path).toBe('/home')

    files.finish()
    await opening
    expect(names).toEqual(['files-folder'])
    expect(router.currentRoute.value.path).toBe('/drive/f/node-1/plans')
  })

  it('opens the last place clicked when the user leaves and returns to an area while it loads', async () => {
    const { router, loading } = await startAtHome()
    const files = loading('files', [
      { path: '', name: 'files', component: {} },
      { path: 'f/:node/:slug?', name: 'files-folder', component: {} },
    ])
    const meet = loading('meet')

    await router.push('/drive')
    await router.push('/meet')
    await router.push('/drive')
    await router.push('/drive/f/node-1/plans')
    files.finish()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('files-folder'))
    meet.finish()
    await flush()

    expect(router.currentRoute.value.name).toBe('files-folder')
    expect(router.currentRoute.value.fullPath).toBe('/drive/f/node-1/plans')
  })

  it('follows a redirect from the area guard once the area code arrives', async () => {
    const { router, loading } = await startAtHome()
    const files = loading('files', [
      { path: '', name: 'files', component: {}, beforeEnter: () => '/drive/recent' },
      { path: 'recent', name: 'files-recent', component: {} },
    ])

    await router.push('/drive')
    files.finish()

    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('files-recent'))
    expect(router.currentRoute.value.path).toBe('/drive/recent')
    router.back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/home'))
  })

  it('opens the error page once when the page fails to open after the area code arrives', async () => {
    const { router, loading } = await startAtHome()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const meet = loading('meet', [
      {
        path: '',
        name: 'meet',
        component: {},
        beforeEnter: () => {
          throw new Error('guard failed')
        },
      },
    ])
    const files = loading('files')
    router.afterEach((to) => {
      if (to.name === 'files') throw new Error('page failed')
    })

    await router.push('/meet')
    meet.finish()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('app-load-error'))
    expect(router.currentRoute.value.query.redirect).toBe('/meet')
    expect(error.mock.calls.filter(([message]) => message === 'Could not load /meet')).toHaveLength(
      1,
    )

    await router.push('/drive')
    files.finish()
    await vi.waitFor(() => expect(router.currentRoute.value.query.redirect).toBe('/drive'))
    expect(router.currentRoute.value.name).toBe('app-load-error')
  })

  it('stays on the landed area without an error page when the area guard cancels', async () => {
    const { router, loading } = await startAtHome()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const files = loading('files', [
      { path: '', name: 'files', component: {}, beforeEnter: () => false },
    ])

    await router.push('/drive')
    files.finish()
    await flush()
    await flush()

    expect(router.currentRoute.value.path).toBe('/drive')
    expect(router.currentRoute.value.name).not.toBe('app-load-error')
    expect(error).not.toHaveBeenCalled()
  })

  it('lands on the area at the click and opens its page in the same history entry once the code arrives', async () => {
    const { router, loading } = await startAtHome()
    const files = loading('files')

    await router.push('/drive')
    expect(router.currentRoute.value.fullPath).toBe('/drive')
    expect(router.currentRoute.value.meta.area).toBe('files')
    expect(router.currentRoute.value.name).not.toBe('files')

    files.finish()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('files'))
    expect(files.loadRoutes).toHaveBeenCalledTimes(1)

    router.back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/home'))
    router.forward()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('files'))
  })

  it('keeps the deep link, query, and hash the user clicked when the area code arrives', async () => {
    const { router, loading } = await startAtHome()
    const files = loading('files', [
      { path: '', name: 'files', component: {} },
      { path: 'f/:node/:slug?', name: 'files-folder', component: {} },
    ])

    await router.push('/drive/f/node-1/plans?view=list#top')
    files.finish()

    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('files-folder'))
    expect(router.currentRoute.value.fullPath).toBe('/drive/f/node-1/plans?view=list#top')
    expect(router.currentRoute.value.params.node).toBe('node-1')
  })

  it('never lets an earlier click take over a later one when its code arrives', async () => {
    const { router, pendingArea, loading, hold } = await startAtHome()
    const meet = loading('meet')
    const files = loading('files')

    await router.push('/meet')
    await router.push('/drive')
    meet.finish()
    await flush()
    expect(router.currentRoute.value.path).toBe('/drive')

    const release = hold('/home')
    const opening = router.push('/home')
    await vi.waitFor(() => expect(pendingArea.value).toBe('home'))
    files.finish()
    await flush()
    expect(router.currentRoute.value.path).toBe('/drive')

    release()
    await opening
    await flush()
    expect(router.currentRoute.value.path).toBe('/home')
  })

  it('opens the error page when the landed area cannot load, but not after the user moved on', async () => {
    const { router, loading } = await startAtHome()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const meet = loading('meet')

    await router.push('/meet')
    await router.push('/home')
    meet.finish(new Error('offline'))
    await flush()
    expect(router.currentRoute.value.path).toBe('/home')

    const files = loading('files')
    await router.push('/drive')
    files.finish(new Error('offline'))
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('app-load-error'))
    expect(router.currentRoute.value.query.redirect).toBe('/drive')
  })

  it('highlights the clicked area while its navigation waits and clears it when another click lands', async () => {
    const { router, pendingArea, loading, hold } = await startAtHome()
    const files = loading('files')
    await router.push('/drive')
    files.finish()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('files'))

    hold('/home')
    void router.push('/home')
    await vi.waitFor(() => expect(pendingArea.value).toBe('home'))
    expect(router.currentRoute.value.meta.area).toBe('files')

    loading('meet')
    await router.push('/meet')
    expect(pendingArea.value).toBeNull()
    expect(router.currentRoute.value.meta.area).toBe('meet')
  })

  it('shows the area sidebar and pane skeleton as soon as it lands, then its page in their place', async () => {
    const { router, loading } = await startAtHome()
    const contacts = { render: () => h('p', { 'data-contacts': '' }, 'Contacts') }
    const people = loading('people', [{ path: '', name: 'people', component: contacts }])
    const root = await mountShell(router)

    await router.push('/contacts')
    await nextTick()
    expect(root.querySelector('[data-area-frame-skeleton="people"]')).not.toBeNull()
    expect(
      root.querySelector(
        '#suite-area-sidebar [data-area-sidebar="people"] [data-area-sidebar-skeleton]',
      ),
    ).not.toBeNull()

    people.finish()
    await vi.waitFor(() => expect(root.querySelector('[data-contacts]')).not.toBeNull())
    expect(root.querySelector('[data-area-frame-skeleton]')).toBeNull()
    expect(root.querySelector('[data-area-sidebar-skeleton]')).toBeNull()
  })

  it('sends a person who is not a Suite admin from Admin to Home without loading Admin', async () => {
    const { router, loading } = await startAtHome()
    const admin = loading('admin')

    await router.push('/admin/users')
    expect(router.currentRoute.value.path).toBe('/home')
    expect(admin.loadRoutes).not.toHaveBeenCalled()
  })
})

describe('share links and shared items', () => {
  const TOKEN = 'L000000000000000000001'

  afterEach(() => {
    state.status = 'authenticated'
    state.remembered = []
    window.suite_is_onboarded = true
    window.suite_can_onboard = false
    vi.restoreAllMocks()
  })

  it.each(['guest', 'authenticated'] as const)(
    'seeds the link store and keeps no token in the URL for a %s',
    async (status) => {
      state.status = status
      const settled = await settle(`/d/doc-1?view=comments#link=${TOKEN}&x=1`)
      expect(settled?.fullPath).toBe('/d/doc-1?view=comments#x=1')
      expect(state.remembered).toEqual([[TOKEN, 'doc-1']])
    },
  )

  it('loads /l/<token> and /drive/l/<token> from the server on a click', async () => {
    await router.push('/d/doc-1')
    const assign = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })

    await router.push(`/l/${TOKEN}`)
    await router.push(`/drive/l/${TOKEN}`)

    expect(assign.mock.calls).toEqual([[`/l/${TOKEN}`], [`/drive/l/${TOKEN}`]])
    expect(router.currentRoute.value.path).toBe('/d/doc-1')
  })

  it('opens a shared item on a site that is not set up, but sends area routes to setup', async () => {
    window.suite_is_onboarded = false
    window.suite_can_onboard = true
    expect((await settle('/d/doc-2'))?.path).toBe('/d/doc-2')
    expect((await settle('/home'))?.path).toBe('/suite/setup')
  })
})

function redirectOf(target: typeof router, name: string): unknown {
  const record = target.getRoutes().find((route) => route.name === name)!
  return record.redirect
}
